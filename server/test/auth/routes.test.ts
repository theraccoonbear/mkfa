import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test } from 'vitest';
import type { Sql } from 'postgres';
import { buildApp } from '../../src/app.ts';
import type { AuthConfig, ProviderId } from '../../src/auth/config.ts';
import { recordingLogger } from '../logs.ts';
import { startDatabase } from './database.ts';
import { CLIENTS, StandIn } from './stand-in.ts';

// RFC 7636, appendix B
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const STATE = 'app-state-of-22-letters';
const APP = 'org.example.mkfa:/signed-in';
const WEB = 'https://mkfa.example.org/signed-in';

const config: AuthConfig = {
  baseUrl: 'https://api.example.org',
  redirects: [APP, WEB],
  keys: new Map(Object.entries(CLIENTS) as [ProviderId, { id: string; secret: string }][]),
};

let sql: Sql;
let stop: () => Promise<void>;
beforeAll(async () => ({ sql, stop } = await startDatabase()));
afterAll(() => stop());
beforeEach(async () => {
  await sql`delete from accounts`;
  await sql`delete from sign_in_flows`;
});

function setUp(settings: Partial<AuthConfig> = {}) {
  const recorder = recordingLogger();
  const standIn = new StandIn();
  const atProvider = (url: string | URL | Request, init?: RequestInit) =>
    standIn.handle(new Request(url, init));
  const server = buildApp(recorder.log, async () => 'ok', {
    auth: { config: { ...config, ...settings }, sql, fetch: atProvider },
  });
  onTestFinished(() => server.close());

  const call = (
    method: 'GET' | 'HEAD' | 'POST' | 'DELETE' | 'OPTIONS',
    url: string,
    { body, token, headers = {} }: { body?: object; token?: string; headers?: object } = {},
  ) =>
    server.inject({
      method,
      url: url.replace(config.baseUrl, ''),
      ...(body && { payload: body }),
      headers: { ...headers, ...(token && { authorization: `Bearer ${token}` }) },
    });
  const start = (
    provider: ProviderId,
    { token, ...body }: { token?: string; [k: string]: unknown } = {},
  ) =>
    call('POST', '/auth/flows', {
      body: { provider, redirect_uri: APP, code_challenge: CHALLENGE, state: STATE, ...body },
      ...(token && { token }),
    });
  /** Up to the provider's redirect back to the server. */
  const visit = async (provider: ProviderId, options = {}) => {
    const started = await start(provider, options);
    expect(started.statusCode).toBe(201);
    const opened = await call('GET', started.json().url);
    expect(opened.statusCode).toBe(303);
    const [cookie = ''] = String(opened.headers['set-cookie']).split(';');
    const back = await atProvider(String(opened.headers.location), { redirect: 'manual' });
    return { url: back.headers.get('location') ?? '', cookie, ticketUrl: started.json().url };
  };
  const comeBack = (url: string, cookie: string) => call('GET', url, { headers: { cookie } });
  /** Up to the parameters that the app receives. */
  const signIn = async (provider: ProviderId, options = {}) => {
    const { url, cookie } = await visit(provider, options);
    const returned = await comeBack(url, cookie);
    expect(returned.statusCode).toBe(303);
    const [target = '', query] = String(returned.headers.location).split('?');
    return { target, answer: new URLSearchParams(query) };
  };
  const collect = (answer: URLSearchParams, verifier = VERIFIER) =>
    call('POST', '/auth/sessions', { body: { code: answer.get('code'), code_verifier: verifier } });
  const newSession = async (provider: ProviderId): Promise<string> => {
    const collected = await collect((await signIn(provider)).answer);
    expect(collected.statusCode).toBe(201);
    return collected.json().token;
  };
  const link = async (provider: ProviderId, token: string) => {
    const { answer } = await signIn(provider, { link: true, token });
    return call('POST', '/auth/account/providers', {
      body: { code: answer.get('code'), code_verifier: VERIFIER },
      token,
    });
  };
  const account = (token: string) => call('GET', '/auth/account', { token });
  return {
    ...recorder,
    standIn,
    call,
    start,
    visit,
    comeBack,
    signIn,
    collect,
    newSession,
    link,
    account,
  };
}

const count = async (table: string) =>
  Number((await sql`select count(*) from ${sql(table)}`)[0]?.count);

test.each(['google', 'facebook', 'github'] as const)('signing in with %s', async (provider) => {
  const { signIn, collect, newSession, account, lines, standIn } = setUp();
  const { target, answer } = await signIn(provider);
  expect(target).toBe(APP);
  expect(answer.get('state')).toBe(STATE);
  expect(await count('accounts')).toBe(0);
  const collected = await collect(answer);
  expect(collected.statusCode).toBe(201);
  expect(collected.headers['cache-control']).toBe('no-store');
  const { token } = collected.json();
  expect((await account(token)).json()).toEqual({ providers: [provider] });

  // the same person again gets the same account and another session
  expect(await newSession(provider)).not.toBe(token);
  expect([await count('accounts'), await count('sessions')]).toEqual([1, 2]);
  standIn.user = '9007199254740002';
  await newSession(provider);
  expect(await count('accounts')).toBe(2);
  expect(await sql`select provider, subject from identities order by subject`).toEqual([
    { provider, subject: '9007199254740001' },
    { provider, subject: '9007199254740002' },
  ]);

  // nor does anything that was sent or stored appear in the logs
  const secrets = [
    token,
    answer.get('code'),
    STATE,
    CHALLENGE,
    VERIFIER,
    '9007199254740001',
    '9007199254740002',
  ];
  for (const secret of secrets) expect(lines.join('')).not.toContain(secret);
  expect(lines.join('')).not.toMatch(/CODE-|ACCESS-|-SECRET|NAME|EMAIL|-client/);
  expect(lines.join('')).toContain('"route":"/auth/callback/:provider"');
});

test('the database holds no secret of a session, an email address or a name', async () => {
  const { newSession, signIn } = setUp();
  const token = await newSession('google');
  const { answer } = await signIn('google');
  const rows = [
    ...(await sql`select s::text as row from sessions s`),
    ...(await sql`select f::text as row from sign_in_flows f`),
    ...(await sql`select i::text as row from identities i`),
  ].map(({ row }) => row);
  expect(rows).toHaveLength(3);
  const hex = (text: string | null) => Buffer.from(text ?? '').toString('hex');
  for (const text of [token, answer.get('code')]) {
    expect(rows.join()).not.toContain(text);
    expect(rows.join()).not.toContain(hex(text));
  }
  expect(rows.join()).not.toMatch(/NAME|EMAIL|ACCESS|CODE/);
});

test('only providers with keys are offered', async () => {
  const { call, start } = setUp({ keys: new Map([['github', CLIENTS.github]]) });
  expect((await call('GET', '/auth/providers')).json()).toEqual({ providers: ['github'] });
  expect((await start('google')).statusCode).toBe(400);
  const none = setUp({ keys: new Map() });
  expect((await none.call('GET', '/auth/providers')).json()).toEqual({ providers: [] });
  expect((await none.call('GET', '/auth/callback/google?code=x&state=y')).statusCode).toBe(400);
});

test.each([
  `${APP}/`,
  `${APP}?next=x`,
  APP.toUpperCase(),
  'org.example.mkfa:/',
  'org.example.other:/signed-in',
  `${WEB}/../other`,
  'https://mkfa.example.org.evil.example/signed-in',
  'http://mkfa.example.org/signed-in',
])('%s is not a redirect on the list', async (redirect_uri) => {
  expect((await setUp().start('google', { redirect_uri })).statusCode).toBe(400);
  expect(await count('sign_in_flows')).toBe(0);
});

test.each([
  { code_challenge: 'plain' },
  { code_challenge: undefined },
  { state: 'short' },
  { state: undefined },
  { provider: 'other' },
])('a flow is not begun with %j', async (body) => {
  expect((await setUp().start('google', body)).statusCode).toBe(400);
});

test('a wrong or replayed state is refused and leads nowhere', async () => {
  const { visit, comeBack, standIn } = setUp();
  const { url, cookie } = await visit('google');
  const wrong = new URL(url);
  wrong.searchParams.set('state', 'x'.repeat(43));
  const missing = new URL(url);
  missing.searchParams.delete('state');
  const otherProvider = url.replace('callback/google', 'callback/github');
  for (const bad of [wrong.href, missing.href, otherProvider]) {
    const refused = await comeBack(bad, cookie);
    expect([refused.statusCode, refused.headers.location]).toEqual([400, undefined]);
  }
  expect((await comeBack(url, cookie)).headers.location).toContain('code=');
  const asked = standIn.requests.length;
  const replayed = await comeBack(url, cookie);
  expect([replayed.statusCode, replayed.headers.location]).toEqual([400, undefined]);
  expect(standIn.requests).toHaveLength(asked);
});

test('only the browser that opened the flow can finish it', async () => {
  const { visit, comeBack } = setUp();
  const [mine, theirs] = [await visit('google'), await visit('google')];
  expect((await comeBack(mine.url, '')).statusCode).toBe(400);
  expect((await comeBack(mine.url, theirs.cookie)).statusCode).toBe(400);
  expect((await comeBack(mine.url, `other=1; ${mine.cookie}`)).statusCode).toBe(303);
});

test('the link that opens a flow works once, and not for HEAD', async () => {
  const { start, call } = setUp();
  const { url } = (await start('google')).json();
  expect((await call('HEAD', url)).statusCode).toBe(404);
  expect((await call('GET', url)).headers['set-cookie']).toMatch(
    /^__Host-mkfa-sign-in=[\w-]{43}; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/,
  );
  expect((await call('GET', url)).statusCode).toBe(400);
});

test('a flow, an uncollected code and a session expire', async () => {
  const { visit, comeBack, signIn, collect, newSession, account } = setUp();
  const { url, cookie } = await visit('google');
  await sql`update sign_in_flows set expires_at = now()`;
  expect((await comeBack(url, cookie)).statusCode).toBe(400);

  const { answer } = await signIn('google');
  const [left] = await sql`select expires_at - now() <= '2 minutes' as short from sign_in_flows
    where step = 'returned'`;
  expect(left?.short).toBe(true);
  await sql`update sign_in_flows set expires_at = now()`;
  expect((await collect(answer)).statusCode).toBe(400);

  const token = await newSession('google');
  await sql`update sessions set expires_at = now()`;
  expect((await account(token)).statusCode).toBe(401);
});

test('use extends a session, up to a year after signing in', async () => {
  const { newSession, account } = setUp();
  const token = await newSession('google');
  const left = async () => {
    expect((await account(token)).statusCode).toBe(200);
    const [row] = await sql`
      select round(extract(epoch from expires_at - now()) / 86400)::int as days from sessions`;
    return row?.days;
  };
  expect(await left()).toBe(90);
  await sql`update sessions set expires_at = now() + interval '5 days'`;
  expect(await left()).toBe(90);
  await sql`update sessions set created_at = now() - interval '355 days'`;
  await sql`update sessions set expires_at = now() + interval '5 days'`;
  expect(await left()).toBe(10);
});

test('a code is collected once, and only with the verifier of the app that began', async () => {
  const { signIn, collect } = setUp();
  const { answer } = await signIn('google');
  // what an app that intercepts the redirect can do; the code is used up by it
  expect((await collect(answer, 'x'.repeat(43))).statusCode).toBe(400);
  expect((await collect(answer)).statusCode).toBe(400);
  const next = await signIn('google');
  expect((await collect(next.answer)).statusCode).toBe(201);
  expect((await collect(next.answer)).statusCode).toBe(400);
});

test('a replayed provider code and a code from another flow are refused', async () => {
  const { visit, comeBack, lines } = setUp();
  const first = await visit('github');
  await comeBack(first.url, first.cookie);
  for (const used of [first, await visit('github')]) {
    const next = await visit('github');
    const url = new URL(next.url);
    // the second was never exchanged, but was issued for another PKCE challenge
    url.searchParams.set('code', new URL(used.url).searchParams.get('code') ?? '');
    const { headers } = await comeBack(url.href, next.cookie);
    expect(headers.location).toBe(`${APP}?state=${STATE}&error=sign_in_failed`);
  }
  expect(lines.join('')).toContain('"msg":"sign-in failed"');
  expect(await count('accounts')).toBe(0);
});

const hour = 3600;
const now = () => Math.floor(Date.now() / 1000);
test.each<[string, string, (standIn: StandIn) => void]>([
  [
    'issuer',
    'JWT_CLAIM_COMPARISON_FAILED',
    (s) => (s.claims = (c) => ({ ...c, iss: 'https://evil.example' })),
  ],
  [
    'audience',
    'JWT_CLAIM_COMPARISON_FAILED',
    (s) => (s.claims = (c) => ({ ...c, aud: 'other-client' })),
  ],
  ['nonce', 'JWT_CLAIM_COMPARISON_FAILED', (s) => (s.claims = (c) => ({ ...c, nonce: 'other' }))],
  ['nonce, missing,', 'INVALID_RESPONSE', (s) => (s.claims = (c) => ({ ...c, nonce: undefined }))],
  [
    'expiry',
    'JWT_TIMESTAMP_CHECK_FAILED',
    (s) => (s.claims = (c) => ({ ...c, iat: now() - 2 * hour, exp: now() - hour })),
  ],
  ['subject, missing,', 'INVALID_RESPONSE', (s) => (s.claims = (c) => ({ ...c, sub: undefined }))],
  ['signature', 'INVALID_RESPONSE', (s) => (s.signWith = StandIn.otherKey())],
  ['key id', 'KEY_SELECTION_FAILED', (s) => (s.header = { kid: 'other' })],
  ['algorithm none', 'INVALID_RESPONSE', (s) => (s.header = { alg: 'none' })],
  ['algorithm HS256', 'INVALID_RESPONSE', (s) => (s.header = { alg: 'HS256' })],
])('an ID token with a wrong %s is refused', async (_name, code, tamper) => {
  for (const provider of ['google', 'facebook'] as const) {
    const { signIn, standIn, lines, records } = setUp();
    tamper(standIn);
    const { answer } = await signIn(provider);
    expect(Object.fromEntries(answer)).toEqual({ state: STATE, error: 'sign_in_failed' });
    expect(records().find(({ msg }) => msg === 'sign-in failed')).toMatchObject({
      err: { code: `OAUTH_${code}` },
    });
    expect(lines.join('')).not.toMatch(/evil|other|9007199254740001|NAME|EMAIL|CODE-|ACCESS-/);
  }
  expect([await count('accounts'), await count('sign_in_flows')]).toEqual([0, 0]);
});

test.each([{ id: null }, { id: '9007199254740001' }, { id: 0 }, { id: 1.5 }, {}])(
  'a GitHub user with %j is refused',
  async (user) => {
    const { signIn, standIn } = setUp();
    standIn.claims = () => user;
    expect((await signIn('github')).answer.get('error')).toBe('sign_in_failed');
  },
);

test('a response from another issuer is refused before the code is sent anywhere', async () => {
  const { visit, comeBack, standIn } = setUp();
  for (const iss of ['https://evil.example', undefined]) {
    const { url, cookie } = await visit('google');
    const mixed = new URL(url);
    if (iss) mixed.searchParams.set('iss', iss);
    else mixed.searchParams.delete('iss');
    expect((await comeBack(mixed.href, cookie)).headers.location).toContain('error=sign_in_failed');
  }
  expect(standIn.requests.filter((request) => request.startsWith('POST'))).toEqual([]);
});

test('the app learns that the user declined, but not what else a provider says', async () => {
  const { signIn, standIn } = setUp();
  standIn.authorizeError = 'access_denied';
  expect((await signIn('facebook')).answer.get('error')).toBe('access_denied');
  standIn.authorizeError = 'server_error';
  expect((await signIn('facebook')).answer.get('error')).toBe('sign_in_failed');
});

test('an account links other providers, and signing in with them leads to it', async () => {
  const { newSession, link, account } = setUp();
  const token = await newSession('google');
  expect((await link('github', token)).statusCode).toBe(204);
  expect((await link('github', token)).statusCode).toBe(204);
  expect((await account(token)).json()).toEqual({ providers: ['github', 'google'] });
  expect((await account(await newSession('github'))).json()).toEqual({
    providers: ['github', 'google'],
  });
  expect(await count('accounts')).toBe(1);
});

test('linking needs a session, and that of the account that began it', async () => {
  const { start, newSession, signIn, collect, call, standIn } = setUp();
  expect((await start('github', { link: true })).statusCode).toBe(401);
  const mine = await newSession('google');
  standIn.user = '9007199254740002';
  const theirs = await newSession('google');
  const attempt = async (token?: string) => {
    const { answer } = await signIn('github', { link: true, token: mine });
    const body = { code: answer.get('code'), code_verifier: VERIFIER };
    return call('POST', '/auth/account/providers', { body, ...(token && { token }) });
  };
  expect((await attempt()).statusCode).toBe(401);
  expect((await attempt(theirs)).statusCode).toBe(400);
  // neither is a linking code good for a session, nor the reverse
  const { answer } = await signIn('github', { link: true, token: mine });
  expect((await collect(answer)).statusCode).toBe(400);
  const plain = await signIn('github');
  const body = { code: plain.answer.get('code'), code_verifier: VERIFIER };
  expect((await call('POST', '/auth/account/providers', { body, token: mine })).statusCode).toBe(
    400,
  );
  expect(await count('identities')).toBe(2);
});

test('an identity of another account is not linked, and accounts are not merged', async () => {
  const { newSession, link, standIn, account } = setUp();
  await newSession('github');
  // the stand-in gives both the same email address
  const token = await newSession('google');
  expect(await count('accounts')).toBe(2);
  const taken = await link('github', token);
  expect([taken.statusCode, taken.json().reason]).toEqual([409, 'identity_in_use']);
  standIn.user = '9007199254740002';
  const second = await link('google', token);
  expect([second.statusCode, second.json().reason]).toEqual([409, 'provider_already_linked']);
  expect((await account(token)).json()).toEqual({ providers: ['google'] });
});

test('the last provider cannot be unlinked', async () => {
  const { newSession, link, call } = setUp();
  const token = await newSession('google');
  const unlink = (provider: string) =>
    call('DELETE', `/auth/account/providers/${provider}`, { token });
  expect((await unlink('github')).statusCode).toBe(404);
  const last = await unlink('google');
  expect([last.statusCode, last.json().reason]).toEqual([409, 'last_provider']);
  await link('github', token);
  expect((await unlink('google')).statusCode).toBe(204);
  expect((await unlink('github')).statusCode).toBe(409);
});

test('signing out ends one session or all of the account', async () => {
  const { newSession, call, account, standIn } = setUp();
  const [a, b, c] = [
    await newSession('google'),
    await newSession('google'),
    await newSession('google'),
  ];
  standIn.user = '9007199254740002';
  const other = await newSession('google');
  expect((await call('DELETE', '/auth/session', { token: a })).statusCode).toBe(204);
  expect((await account(a)).statusCode).toBe(401);
  expect((await account(b)).statusCode).toBe(200);
  expect((await call('DELETE', '/auth/sessions', { token: b })).statusCode).toBe(204);
  expect((await account(c)).statusCode).toBe(401);
  expect((await account(other)).statusCode).toBe(200);
});

test('deleting an account removes everything that refers to it, and nothing else', async () => {
  const { newSession, link, start, call, account, standIn } = setUp();
  const token = await newSession('google');
  await link('github', token);
  await start('facebook', { link: true, token });
  standIn.user = '9007199254740002';
  const other = await newSession('google');
  expect((await call('DELETE', '/auth/account', { token })).statusCode).toBe(204);
  expect((await account(token)).statusCode).toBe(401);
  expect((await account(other)).statusCode).toBe(200);
  const left = [];
  for (const table of ['accounts', 'identities', 'sessions', 'sign_in_flows'])
    left.push(await count(table));
  expect(left).toEqual([1, 1, 1, 0]);
  standIn.user = '9007199254740001';
  await newSession('google');
  expect(await count('accounts')).toBe(2);
});

test('every reference to an account, now and in later tables, is deleted with it', async () => {
  // follows the references, so that a table under a later table counts too
  const kept = await sql`
    with recursive owned as (
      select 'accounts'::regclass::oid as id
      union select conrelid from pg_constraint join owned on confrelid = id where contype = 'f'
    )
    select conrelid::regclass::text as name from pg_constraint join owned on confrelid = id
    where contype = 'f' and confdeltype <> 'c'`;
  expect(kept).toEqual([]);
  const unbound = await sql`
    select attrelid::regclass::text as name from pg_attribute a
    join pg_class c on c.oid = attrelid and relkind in ('r', 'p')
    where attname = 'account_id' and not exists (
      select from pg_constraint where contype = 'f' and conrelid = attrelid
        and confrelid = 'accounts'::regclass and conkey = array[attnum])`;
  expect(unbound).toEqual([]);
});

test.each(['', 'Bearer', 'Bearer x', `Basic ${'x'.repeat(43)}`, `Bearer ${'x'.repeat(43)}`])(
  'authorization "%s" is no session',
  async (authorization) => {
    const { call } = setUp();
    for (const [method, path] of [
      ['GET', 'account'],
      ['DELETE', 'account'],
      ['DELETE', 'account/providers/google'],
      ['DELETE', 'session'],
      ['DELETE', 'sessions'],
    ] as const) {
      const refused = await call(method, `/auth/${path}`, { headers: { authorization } });
      expect([refused.statusCode, refused.headers['www-authenticate']]).toEqual([401, 'Bearer']);
    }
  },
);

test('the web build signs in from its own origin, and other origins may not read', async () => {
  const { signIn, collect, call } = setUp();
  const { target, answer } = await signIn('google', { redirect_uri: WEB });
  expect(target).toBe(WEB);
  expect((await collect(answer)).statusCode).toBe(201);
  const preflight = (origin: string) =>
    call('OPTIONS', '/auth/sessions', {
      headers: { origin, 'access-control-request-method': 'POST' },
    });
  const allowed = (await preflight('https://mkfa.example.org')).headers;
  expect(allowed['access-control-allow-origin']).toBe('https://mkfa.example.org');
  expect(allowed['access-control-allow-headers']).toContain('authorization');
  expect(allowed['access-control-allow-credentials']).toBeUndefined();
  const other = (await preflight('https://evil.example')).headers;
  expect(other['access-control-allow-origin']).toBeUndefined();
});

test('attempts are limited per client, with the answer readable by the web build', async () => {
  const { start, call } = setUp();
  for (let i = 0; i < 20; i += 1) expect((await start('google')).statusCode).toBe(201);
  const refused = await start('google');
  expect(refused.statusCode).toBe(429);
  expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
  const headers = { origin: 'https://mkfa.example.org' };
  const statuses = [];
  for (let i = 0; i < 121; i += 1)
    statuses.push(await call('POST', '/auth/sessions', { body: {}, headers }));
  expect(statuses.map((r) => r.statusCode).indexOf(429)).toBe(120);
  expect(statuses.at(-1)?.headers['access-control-allow-origin']).toBe(headers.origin);
});
