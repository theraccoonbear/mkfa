import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createAccount } from '../src/account/account';
import { AccountScreen } from '../src/account/AccountScreen';
import { createApi } from '../src/account/api';
import { challengeOf, newSecret } from '../src/account/secrets';
import type { Entry, Vault } from '../src/account/vault';

jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual<{
    randomBytes: (count: number) => ArrayLike<number>;
    createHash: (name: string) => {
      update: (text: string) => { digest: (encoding: string) => string };
    };
  }>('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    CryptoEncoding: { BASE64: 'base64' },
    getRandomBytesAsync: async (count: number) => new Uint8Array(crypto.randomBytes(count)),
    digestStringAsync: async (_: string, text: string) =>
      crypto.createHash('sha256').update(text).digest('base64'),
  };
});
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-web-browser', () => ({}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const BACKEND = 'https://backend.example.org';
const RETURN = 'example.mkfa:/signed-in';
const TOKEN = 'T'.repeat(43);

type Answer = { status: number; body?: object } | Error;
interface Asked {
  readonly token: string | undefined;
  readonly body: Record<string, unknown>;
}

/** Answers as ADR-1014 says; web-test/sign-in.ts has the server's own code instead. */
function setUp({
  session,
  entries = new Map<Entry, string>(),
}: { session?: string; entries?: Map<Entry, string> } = {}) {
  if (session !== undefined) entries.set('session', session);
  const asked = new Map<string, Asked[]>();
  const answers: Record<string, Answer> = {
    'GET /providers': { status: 200, body: { providers: ['github', 'google', 'other'] } },
    'GET /account': { status: 200, body: { providers: ['google'] } },
    'POST /flows': { status: 201, body: { url: `${BACKEND}/auth/flows/ticket` } },
    'POST /sessions': { status: 201, body: { token: TOKEN } },
    'POST /account/providers': { status: 204 },
    'DELETE /account/providers/github': { status: 204 },
    'DELETE /session': { status: 204 },
    'DELETE /sessions': { status: 204 },
    'DELETE /account': { status: 204 },
  };
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = `${init?.method} ${String(input).replace(`${BACKEND}/auth`, '')}`;
    const headers = new Headers(init?.headers);
    asked.set(request, [
      ...(asked.get(request) ?? []),
      {
        token: headers.get('authorization')?.replace('Bearer ', ''),
        body: JSON.parse(String(init?.body ?? '{}')),
      },
    ]);
    const answer = answers[request];
    if (!answer) throw new Error(`not expected: ${request}`);
    if (answer instanceof Error) throw answer;
    return {
      ok: answer.status < 300,
      status: answer.status,
      json: async () => answer.body,
    } as Response;
  });
  const vault: Vault = {
    read: async (entry) => entries.get(entry),
    write: async (entry, value) => void entries.set(entry, value),
    remove: async (entry) => void entries.delete(entry),
  };
  const opened: string[] = [];
  const open = jest.fn(async (url: string) => void opened.push(url));
  const start = () =>
    createAccount({ api: createApi(BACKEND), vault, open, redirect: () => RETURN });
  const account = start();
  const last = (request: string) => asked.get(request)?.at(-1);
  /** The query with which the browser comes back from the newest attempt. */
  const back = (answer: Record<string, string>) =>
    String(new URLSearchParams({ state: String(last('POST /flows')?.body.state), ...answer }));
  return { account, start, vault, entries, asked, answers, opened, open, last, back };
}

const ignored = () => undefined;
const press = (label: string) => fireEvent.press(screen.getByRole('button', { name: label }));
const show = async (account: ReturnType<typeof createAccount>) => {
  await render(<AccountScreen account={account} back={ignored} />);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
};
const buttons = () =>
  screen.getAllByRole('button').map((button) => button.props.accessibilityLabel ?? undefined);

afterEach(() => jest.restoreAllMocks());

test('the challenge is that of RFC 7636, appendix B, and secrets are 32 bytes', async () => {
  expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
  const secrets = await Promise.all(Array.from({ length: 50 }, newSecret));
  for (const secret of secrets) expect(secret).toMatch(/^[\w-]{43}$/);
  expect(new Set(secrets).size).toBe(50);
});

test('nothing is asked before the screen is opened', () => {
  const { asked } = setUp({ session: TOKEN });
  expect(asked.size).toBe(0);
});

test('signing in sends the challenge first and the verifier last', async () => {
  const { account, entries, last, opened, back } = setUp();
  await account.refresh();
  expect(account.state()).toMatchObject({ signedIn: false, offered: ['google', 'github'] });
  await account.begin('google');
  const flow = last('POST /flows');
  expect(flow?.token).toBeUndefined();
  expect(flow?.body).toEqual({
    provider: 'google',
    redirect_uri: RETURN,
    code_challenge: expect.stringMatching(/^[\w-]{43}$/),
    state: expect.stringMatching(/^[\w-]{22,128}$/),
  });
  expect(opened).toEqual([`${BACKEND}/auth/flows/ticket`]);
  expect(account.state().waiting).toBe('google');

  const recognised = jest.fn();
  await account.finish(back({ code: 'CODE' }), recognised);
  expect(recognised).toHaveBeenCalledTimes(1);
  const collected = last('POST /sessions')?.body;
  expect(collected?.code).toBe('CODE');
  const verifier = String(collected?.code_verifier);
  expect(await challengeOf(verifier)).toBe(flow?.body.code_challenge);
  expect([...entries]).toEqual([['session', TOKEN]]);
  expect(account.state()).toMatchObject({
    signedIn: true,
    linked: ['google'],
    waiting: undefined,
    busy: false,
    notice: undefined,
  });
});

test('the app may end while the browser is open', async () => {
  const { account, start, entries, back } = setUp();
  await account.begin('google');
  const after = start();
  await after.finish(back({ code: 'CODE' }), ignored);
  expect(after.state().signedIn).toBe(true);
  expect(entries.get('session')).toBe(TOKEN);
});

test('a return that Android reports twice is taken once', async () => {
  const { account, asked, back } = setUp();
  await account.begin('google');
  const query = back({ code: 'CODE' });
  await Promise.all([account.finish(query, ignored), account.finish(query, ignored)]);
  expect(asked.get('POST /sessions')).toHaveLength(1);
  expect(account.state().notice).toBeUndefined();
});

test.each([
  ['access_denied', 'declined'],
  ['sign_in_failed', 'failed'],
])('the answer %s signs nobody in', async (error, kind) => {
  const { account, asked, entries, back } = setUp();
  await account.begin('github');
  await account.finish(back({ error }), ignored);
  expect(account.state()).toMatchObject({
    waiting: undefined,
    notice: { kind, provider: 'github' },
  });
  expect(asked.has('POST /sessions')).toBe(false);
  expect(entries.size).toBe(0);
});

test('a return with another state changes nothing, and the right one still counts', async () => {
  const { account, asked, back } = setUp();
  const recognised = jest.fn();
  await account.finish('state=foreign&code=CODE', recognised);
  await account.begin('google');
  for (const query of ['state=foreign&code=CODE', 'code=CODE', '', 'state=&error=access_denied']) {
    await account.finish(query, recognised);
  }
  expect(recognised).not.toHaveBeenCalled();
  expect(asked.has('POST /sessions')).toBe(false);
  expect(account.state()).toMatchObject({ waiting: 'google', notice: undefined });
  await account.finish(back({ code: 'CODE' }), recognised);
  expect(account.state().signedIn).toBe(true);
});

test('a second attempt takes the place of the first', async () => {
  const { account, asked, back } = setUp();
  await account.begin('google');
  const first = back({ code: 'FIRST' });
  await account.begin('github');
  await account.finish(first, ignored);
  expect(asked.has('POST /sessions')).toBe(false);
  expect(account.state().waiting).toBe('github');
  await account.finish(back({ code: 'SECOND' }), ignored);
  expect(asked.get('POST /sessions')?.map(({ body }) => body.code)).toEqual(['SECOND']);
});

test('of two attempts begun at once only the newer opens the browser', async () => {
  const { account, entries, opened } = setUp();
  await Promise.all([account.begin('google'), account.begin('github')]);
  expect(opened).toHaveLength(1);
  expect(JSON.parse(entries.get('attempt') ?? '')).toMatchObject({ provider: 'github' });
});

test('a code that the server refuses, or an answer that is lost', async () => {
  const { account, answers, entries, back } = setUp();
  answers['POST /sessions'] = { status: 400, body: { error: 'Bad Request' } };
  await account.begin('google');
  await account.finish(back({ code: 'CODE' }), ignored);
  expect(account.state().notice).toEqual({ kind: 'failed', provider: 'google' });
  answers['POST /sessions'] = new TypeError('Network request failed');
  await account.begin('google');
  await account.finish(back({ code: 'CODE' }), ignored);
  expect(account.state()).toMatchObject({ busy: false, notice: { kind: 'unreachable' } });
  expect(entries.size).toBe(0);
});

test('without a connection, a browser or a place to keep it, an attempt ends at once', async () => {
  const { account, answers, open, vault } = setUp();
  open.mockRejectedValueOnce(new Error('No matching browser activity found'));
  await account.begin('google');
  expect(account.state()).toMatchObject({ waiting: undefined, notice: { kind: 'noBrowser' } });
  jest.spyOn(vault, 'write').mockRejectedValueOnce(new Error('denied'));
  await account.begin('google');
  expect(account.state()).toMatchObject({ waiting: undefined, notice: { kind: 'notStored' } });
  answers['POST /flows'] = new TypeError('Network request failed');
  await account.begin('google');
  expect(account.state()).toMatchObject({ waiting: undefined, notice: { kind: 'unreachable' } });
  expect(open).toHaveBeenCalledTimes(1);
});

test('a session that cannot be kept is ended on the server', async () => {
  const { account, vault, last, back } = setUp();
  await account.begin('google');
  jest.spyOn(vault, 'write').mockRejectedValueOnce(new Error('denied'));
  await account.finish(back({ code: 'CODE' }), ignored);
  expect(last('DELETE /session')?.token).toBe(TOKEN);
  expect(account.state()).toMatchObject({ busy: false, notice: { kind: 'notStored' } });
  expect(account.state().signedIn).not.toBe(true);
});

test('a session that has ended is dropped, and one can sign in again', async () => {
  const { account, answers, entries } = setUp({ session: TOKEN });
  answers['GET /account'] = { status: 401, body: { error: 'Unauthorized' } };
  await show(account);
  expect(screen.getByText(/Your sign-in has ended. Your recordings are still/)).toBeTruthy();
  expect(entries.size).toBe(0);
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
});

test('linking carries the session, and its conflicts are explained', async () => {
  const { account, answers, last, back } = setUp({ session: TOKEN });
  await account.refresh();
  await account.begin('github');
  expect(last('POST /flows')).toMatchObject({ token: TOKEN, body: { link: true } });
  answers['GET /account'] = { status: 200, body: { providers: ['github', 'google'] } };
  await account.finish(back({ code: 'CODE' }), ignored);
  expect(last('POST /account/providers')).toMatchObject({ token: TOKEN, body: { code: 'CODE' } });
  expect(account.state()).toMatchObject({
    linked: ['google', 'github'],
    notice: { kind: 'linked', provider: 'github' },
  });
  for (const [reason, kind] of [
    ['identity_in_use', 'identityInUse'],
    ['provider_already_linked', 'alreadyLinked'],
  ]) {
    answers['POST /account/providers'] = { status: 409, body: { error: 'Conflict', reason } };
    await account.begin('github');
    await account.finish(back({ code: 'CODE' }), ignored);
    expect(account.state()).toMatchObject({ signedIn: true, notice: { kind, provider: 'github' } });
  }
});

test('signed out in between, a link is not completed and nobody is signed in', async () => {
  const { account, asked, entries, back } = setUp({ session: TOKEN });
  await account.refresh();
  await account.begin('github');
  entries.delete('session');
  await account.finish(back({ code: 'CODE' }), ignored);
  expect(asked.has('POST /account/providers')).toBe(false);
  expect(asked.has('POST /sessions')).toBe(false);
  expect(account.state()).toMatchObject({ signedIn: false, notice: { kind: 'ended' } });
});

test('removing a provider points to signing out everywhere', async () => {
  const { account, answers } = setUp({ session: TOKEN });
  answers['GET /account'] = { status: 200, body: { providers: ['google', 'github'] } };
  await show(account);
  answers['GET /account'] = { status: 200, body: { providers: ['google'] } };
  await press('Remove GitHub');
  await screen.findByText(/GitHub is removed.*sign out everywhere/);
  // The only one that is left cannot be removed.
  expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  answers['DELETE /account/providers/github'] = {
    status: 409,
    body: { error: 'Conflict', reason: 'last_provider' },
  };
  await act(() => account.unlink('github'));
  expect(screen.getByText('The only way to sign in cannot be removed.')).toBeTruthy();
});

test('signing out works without a connection too', async () => {
  const { account, answers, entries, last } = setUp({ session: TOKEN });
  await show(account);
  answers['DELETE /session'] = new TypeError('Network request failed');
  await press('Sign out');
  await screen.findByText(/signed out on this device.*The server could not be told/);
  expect(last('DELETE /session')?.token).toBe(TOKEN);
  expect(entries.size).toBe(0);
});

test('signing out everywhere needs the server, and stays signed in without it', async () => {
  const { account, answers, entries } = setUp({ session: TOKEN });
  await show(account);
  answers['DELETE /sessions'] = new TypeError('Network request failed');
  await press('Sign out everywhere');
  await screen.findByText(/The server cannot be reached/);
  expect(entries.get('session')).toBe(TOKEN);
  answers['DELETE /sessions'] = { status: 204 };
  await press('Sign out everywhere');
  await screen.findByText(/signed out on all devices/);
  expect(entries.size).toBe(0);
});

test('deleting the account asks first', async () => {
  const { account, asked, entries } = setUp({ session: TOKEN });
  await show(account);
  await press('Delete account');
  await screen.findByText(/Delete your account for good/);
  await press('Keep');
  expect(asked.has('DELETE /account')).toBe(false);
  await press('Delete account');
  await press('Delete');
  await screen.findByText('Your account is deleted. Your recordings are still on this device.');
  expect(asked.get('DELETE /account')).toHaveLength(1);
  expect(entries.size).toBe(0);
});

test('without the server the screen says so and tries again', async () => {
  const { account, answers } = setUp();
  const { 'GET /providers': offered } = answers;
  answers['GET /providers'] = new TypeError('Network request failed');
  await show(account);
  expect(screen.getByText(/mkfa works without an account/)).toBeTruthy();
  expect(screen.getByText(/The server cannot be reached/)).toBeTruthy();
  if (offered) answers['GET /providers'] = offered;
  await press('Try again');
  await screen.findByRole('button', { name: 'Continue with GitHub' });
  expect(screen.queryByText(/The server cannot be reached/)).toBeNull();
});

test('what has happened is not said again when the screen is opened later', async () => {
  const { account } = setUp({ session: TOKEN });
  await show(account);
  await press('Sign out');
  await screen.findByText(/You are signed out/);
  await screen.unmount();
  await show(account);
  expect(screen.queryByText(/You are signed out/)).toBeNull();
  expect(screen.getByText(/You are not signed in, and you do not have to be/)).toBeTruthy();
});

test('a backend that offers no provider is not an error', async () => {
  const { account, answers } = setUp();
  answers['GET /providers'] = { status: 200, body: { providers: [] } };
  await show(account);
  expect(screen.getByText('Signing in is not possible at the moment.')).toBeTruthy();
  expect(buttons()).toHaveLength(1);
});
