import { randomUUID } from 'node:crypto';
import type { FixPiece } from '@mkfa/core';
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test } from 'vitest';
import type { Sql } from 'postgres';
import { buildApp } from '../../src/app.ts';
import { hash, newSecret } from '../../src/auth/secrets.ts';
import { startDatabase } from '../auth/database.ts';
import { recordingLogger } from '../logs.ts';
import { TRACES, walk } from './track.ts';

let sql: Sql;
let stop: () => Promise<void>;
beforeAll(async () => ({ sql, stop } = await startDatabase()));
afterAll(() => stop());
beforeEach(() => sql`delete from accounts`);

async function signIn() {
  const token = newSecret();
  const [account] = await sql`insert into accounts default values returning id`;
  await sql`
    insert into sessions (token_hash, account_id, expires_at)
    values (${hash(token)}, ${account?.id}, now() + interval '1 day')`;
  return { token, account: account?.id as string };
}

async function setUp() {
  const recorder = recordingLogger();
  const app = buildApp(recorder.log, async () => 'ok', {
    auth: {
      config: { baseUrl: '', redirects: ['https://mkfa.example.org/signed-in'], keys: new Map() },
      sql,
    },
  });
  onTestFinished(() => app.close());
  const { token, account } = await signIn();
  const call = (
    method: 'GET' | 'PUT' | 'DELETE' | 'OPTIONS',
    path: string,
    body?: unknown,
    headers: object = { authorization: `Bearer ${token}` },
  ) =>
    app.inject({
      method,
      url: `/recordings${path}`,
      headers: { ...headers, ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && {
        payload: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    });
  const as = (other: string) => ({ authorization: `Bearer ${other}` });
  const upload = async (segments = [3], seed = 1) => {
    const id = randomUUID();
    const { recording, pieces } = walk(segments, seed);
    expect((await call('PUT', `/${id}`, recording)).statusCode).toBe(200);
    for (const [n, piece] of pieces.entries())
      expect((await call('PUT', `/${id}/pieces/${n}`, piece)).statusCode).toBe(200);
    return id;
  };
  return { ...recorder, app, call, as, upload, token, account };
}

const count = async (table: string) =>
  Number((await sql`select count(*) from ${sql(table)}`)[0]?.count);

test('a recording comes back exactly as it was sent', async () => {
  const { call } = await setUp();
  const id = randomUUID();
  const { recording, pieces } = walk([700, 0, 1500, 1]);
  // the extremes of a double, and digits that only the shortest exact form keeps
  const extremes = [5e-324, 0.1 + 0.2, 1e9, 4294967.295, 2.2250738585072014e-308];
  const first = pieces[0] as FixPiece;
  pieces[0] = {
    ...first,
    altitude: [...extremes, -1e9, null, ...first.altitude.slice(7)],
    speed: [...extremes, null, ...first.speed.slice(6)],
    speedAccuracy: first.speedAccuracy.map(() => null),
    lat: [-90, 90, ...first.lat.slice(2)],
    lon: [180, -180, -5e-324, ...first.lon.slice(3)],
  };
  expect((await call('PUT', `/${id}`, recording)).json()).toEqual({ missing: [0, 1, 2] });
  const answers = [];
  for (const [n, piece] of pieces.entries())
    answers.push((await call('PUT', `/${id}/pieces/${n}`, piece)).json());
  expect(answers).toEqual([{ complete: false }, { complete: false }, { complete: true }]);

  const got = await call('GET', `/${id}`);
  expect(got.headers['cache-control']).toBe('no-store');
  expect(got.body).toBe(JSON.stringify(recording));
  for (const [n, piece] of pieces.entries()) {
    const { body } = await call('GET', `/${id}/pieces/${n}`);
    expect(JSON.parse(body)).toStrictEqual(piece);
  }
  expect((await call('GET', `/${id}/pieces/3`)).statusCode).toBe(404);
});

test('an upload can be repeated at every step and continued in any order', async () => {
  const { call } = await setUp();
  const id = randomUUID();
  const { recording, pieces } = walk([2500]);
  const send = async (n: number) => (await call('PUT', `/${id}/pieces/${n}`, pieces[n])).json();
  const missing = async () => (await call('PUT', `/${id}`, recording)).json();
  expect(await missing()).toEqual({ missing: [0, 1, 2] });
  expect(await missing()).toEqual({ missing: [0, 1, 2] });
  expect([await send(1), await send(1)]).toEqual([{ complete: false }, { complete: false }]);
  expect(await missing()).toEqual({ missing: [0, 2] });
  expect([await send(2), await send(0), await send(0), await send(1)]).toEqual([
    { complete: false },
    { complete: true },
    { complete: true },
    { complete: true },
  ]);
  expect(await missing()).toEqual({ missing: [] });
  expect([await count('recordings'), await count('recording_pieces')]).toEqual([1, 3]);
  expect((await call('GET', '')).json()).toEqual({
    changes: [{ id, deleted: false }],
    cursor: '1',
    more: false,
  });
});

test('other content under the same id is refused, before and after completion', async () => {
  const { call } = await setUp();
  const id = randomUUID();
  const { recording, pieces } = walk([1001]);
  const other = walk([1001], 2);
  const differs = { error: 'Conflict', reason: 'different' };
  await call('PUT', `/${id}`, recording);
  await call('PUT', `/${id}/pieces/0`, pieces[0]);
  for (let round = 0; round < 2; round += 1) {
    const refused = [
      await call('PUT', `/${id}`, { ...recording, endedAt: recording.endedAt + 1 }),
      await call('PUT', `/${id}/pieces/0`, other.pieces[0]),
    ];
    expect(refused.map((r) => [r.statusCode, r.json()])).toEqual([
      [409, differs],
      [409, differs],
    ]);
    await call('PUT', `/${id}/pieces/1`, pieces[1]);
  }
  expect((await call('GET', `/${id}/pieces/0`)).json()).toEqual(pieces[0]);
  // the order of the keys is no difference
  const { startedAt, endedAt, segments } = recording;
  expect((await call('PUT', `/${id}`, { segments, endedAt, startedAt })).statusCode).toBe(200);
});

test('an incomplete recording is not visible', async () => {
  const { call } = await setUp();
  const id = randomUUID();
  const { recording, pieces } = walk([1500]);
  await call('PUT', `/${id}`, recording);
  await call('PUT', `/${id}/pieces/0`, pieces[0]);
  expect((await call('GET', `/${id}`)).statusCode).toBe(404);
  expect((await call('GET', `/${id}/pieces/0`)).statusCode).toBe(404);
  expect((await call('GET', '')).json()).toEqual({ changes: [], cursor: '0', more: false });
});

test('the cursor leads through all changes, deletions included', async () => {
  const { call, upload } = await setUp();
  const [a, b, c] = [await upload(), await upload(), await upload()];
  const since = async (after: string) => (await call('GET', `?after=${after}`)).json();
  const all = await since('0');
  expect(all.changes.map(({ id }: { id: string }) => id)).toEqual([a, b, c]);
  expect((await call('DELETE', `/${a}`)).statusCode).toBe(204);
  expect((await call('DELETE', `/${a}`)).statusCode).toBe(204);
  const later = await since(all.cursor);
  expect(later).toEqual({ changes: [{ id: a, deleted: true }], cursor: '4', more: false });
  expect((await since('4')).cursor).toBe('4');
  // a device that starts now hears of each id once
  expect((await since('0')).changes).toHaveLength(3);
  const ahead = await call('GET', '?after=5');
  expect([ahead.statusCode, ahead.json().reason]).toEqual([409, 'unknown_cursor']);
});

test('a long list of changes comes in pages', async () => {
  const { call, account } = await setUp();
  await sql`
    insert into recordings (account_id, id, fixes, size, change, deleted)
    select ${account}, gen_random_uuid(), 0, 0, n, true from generate_series(1, 1001) n`;
  await sql`update accounts set last_change = 1001 where id = ${account}`;
  const seen = new Set<string>();
  const pages = [];
  for (let after = '0', more = true; more;) {
    const page = (await call('GET', `?after=${after}`)).json();
    for (const { id } of page.changes) seen.add(id);
    pages.push([page.changes.length, page.cursor]);
    ({ cursor: after, more } = page);
  }
  expect(pages).toEqual([
    [500, '500'],
    [500, '1000'],
    [1, '1001'],
  ]);
  expect(seen.size).toBe(1001);
});

test('a deleted recording leaves nothing but its id and does not come back', async () => {
  const { call, upload } = await setUp();
  const id = await upload([3]);
  const { recording, pieces } = walk([3]);
  await call('DELETE', `/${id}`);
  expect(await count('recording_pieces')).toBe(0);
  const [row] = await sql`select started_at, ended_at, segments, fixes, size from recordings`;
  expect(row).toEqual({ started_at: null, ended_at: null, segments: null, fixes: 0, size: 0 });
  const answers = [
    await call('GET', `/${id}`),
    await call('GET', `/${id}/pieces/0`),
    await call('PUT', `/${id}`, recording),
    await call('PUT', `/${id}/pieces/0`, pieces[0]),
  ];
  expect(answers.map(({ statusCode }) => statusCode)).toEqual([404, 404, 410, 410]);
});

test('an upload that was not finished can be deleted', async () => {
  const { call } = await setUp();
  const id = randomUUID();
  const { recording, pieces } = walk([1500]);
  await call('PUT', `/${id}`, recording);
  await call('PUT', `/${id}/pieces/0`, pieces[0]);
  expect((await call('DELETE', `/${id}`)).statusCode).toBe(204);
  expect(await count('recording_pieces')).toBe(0);
  expect((await call('PUT', `/${id}/pieces/1`, pieces[1])).statusCode).toBe(410);
});

test("another account's recording is answered like one that does not exist", async () => {
  const { call, as, upload } = await setUp();
  const theirs = await upload([1500]);
  const headers = as((await signIn()).token);
  const { recording, pieces } = walk([1500], 7);
  const requests = [
    ['GET', '', undefined],
    ['GET', '/pieces/0', undefined],
    ['PUT', '/pieces/0', pieces[0]],
    ['DELETE', '', undefined],
    ['PUT', '', recording],
    ['PUT', '/pieces/1', pieces[1]],
    ['GET', '', undefined],
    ['PUT', '/pieces/0', pieces[0]],
    ['GET', '', undefined],
    ['DELETE', '', undefined],
    ['GET', '', undefined],
  ] as const;
  const answers = async (id: string) => {
    const list = [];
    for (const [method, path, body] of requests) {
      const {
        statusCode,
        headers: sent,
        body: text,
      } = await call(method, `/${id}${path}`, body, headers);
      list.push([statusCode, sent['content-length'], text]);
    }
    return list;
  };
  const known = await answers(theirs);
  expect(known).toEqual(await answers(randomUUID()));
  expect(known.map(([status]) => status)).toEqual([
    404, 404, 404, 404, 200, 200, 404, 200, 200, 204, 404,
  ]);
  expect((await call('GET', `/${theirs}`)).json()).toEqual(walk([1500]).recording);
  expect((await call('GET', `/${theirs}/pieces/0`)).json()).toEqual(walk([1500]).pieces[0]);
  expect((await call('GET', '')).json().changes).toEqual([{ id: theirs, deleted: false }]);
});

test('nothing is answered without a session, not even about a body', async () => {
  const { call, upload } = await setUp();
  const id = await upload();
  for (const headers of [{}, { authorization: `Bearer ${newSecret()}` }]) {
    for (const [method, path] of [
      ['GET', ''],
      ['GET', `/${id}`],
      ['GET', `/${id}/pieces/0`],
      ['PUT', `/${id}`],
      ['PUT', `/${id}/pieces/0`],
      ['DELETE', `/${id}`],
    ] as const) {
      const refused = await call(method, path, method === 'PUT' ? '{' : undefined, headers);
      expect([refused.statusCode, refused.headers['www-authenticate']]).toEqual([401, 'Bearer']);
    }
  }
});

test('deleting the account deletes its recordings, in steps, and nobody else’s', async () => {
  const { app, call, upload, token, account } = await setUp();
  const other = await signIn();
  await upload([1500]);
  await call('DELETE', `/${await upload()}`);
  await sql`
    insert into recordings (account_id, id, started_at, ended_at, segments, fixes, size)
    select a.id, gen_random_uuid(), 0, 0, '[]', 400000, 400000
    from accounts a, generate_series(1, 7)`;
  const headers = { authorization: `Bearer ${token}` };
  const deleted = await app.inject({ method: 'DELETE', url: '/auth/account', headers });
  expect(deleted.statusCode).toBe(204);
  expect(await sql`select distinct account_id as id from recordings`).toEqual([
    { id: other.account },
  ]);
  expect(account).not.toBe(other.account);
  expect([await count('recordings'), await count('recording_pieces')]).toEqual([7, 0]);
});

test('an abandoned upload is removed after 30 days, a complete recording never', async () => {
  const { call, upload } = await setUp();
  const kept = await upload();
  const { recording } = walk([5]);
  const [old, recent] = [randomUUID(), randomUUID()];
  for (const id of [old, recent]) await call('PUT', `/${id}`, recording);
  await sql`update recordings set created_at = now() - interval '31 days' where id in (${kept}, ${old})`;
  await sql`update recordings set created_at = now() - interval '29 days' where id = ${recent}`;
  await call('PUT', `/${randomUUID()}`, recording);
  const ids = (await sql`select id from recordings`).map(({ id }) => id);
  expect(ids).toHaveLength(3);
  expect(ids).toEqual(expect.arrayContaining([kept, recent]));
});

test('an account has a limit of recordings, deleted ones included, and of fixes', async () => {
  const { call, as, upload } = await setUp();
  const { recording } = walk([5]);
  const id = await upload([5]);
  const full = async (headers: object) => {
    const answer = await call('PUT', `/${randomUUID()}`, recording, headers);
    return answer.statusCode === 409 && answer.json().reason === 'account_full';
  };
  const [many, long] = [await signIn(), await signIn()];
  await sql`
    insert into recordings (account_id, id, fixes, size, change, deleted)
    select ${many.account}, gen_random_uuid(), 0, 0, n, true from generate_series(1, 49999) n`;
  expect([await full(as(many.token)), await full(as(many.token))]).toEqual([false, true]);
  // the five fixes and their segment just fit
  await sql`
    insert into recordings (account_id, id, started_at, ended_at, segments, fixes, size)
    values (${long.account}, gen_random_uuid(), 0, 0, '[]', 1, 49999994)`;
  expect([await full(as(long.token)), await full(as(long.token))]).toEqual([false, true]);
  expect((await call('PUT', `/${id}`, recording)).json()).toEqual({ missing: [] });
});

test.each([
  ['PUT', '/ID', { startedAt: 1, endedAt: 2, segments: [] }],
  ['PUT', '/ID', '{"startedAt":'],
  ['PUT', '/ID', 'null'],
  ['PUT', '/ID/pieces/0', { ...walk([3]).pieces[0], lat: [91, 0, 0] }],
  ['PUT', '/ID/pieces/0', JSON.stringify(walk([3]).pieces[0]).replace(/43\.\d+/, '1e999')],
  ['PUT', '/ID/pieces/0', walk([2]).pieces[0]],
  ['PUT', '/ID/pieces/0', walk([4]).pieces[0]],
  ['PUT', '/ID/pieces/1', walk([3]).pieces[0]],
  ['PUT', '/ID/pieces/01', walk([3]).pieces[0]],
  ['PUT', '/ID/pieces/-1', walk([3]).pieces[0]],
  ['GET', '/ID/pieces/1000', undefined],
  ['GET', '/1', undefined],
  ['GET', '/00000000-0000-1000-8000-000000000000', undefined],
  ['DELETE', "/' or true", undefined],
  ['GET', '?after=-1', undefined],
  ['GET', '?after=', undefined],
  ['GET', '?after=1&after=2', undefined],
  ['GET', '?after=9999999999999999999', undefined],
] as const)('%s %s with %j is refused and stores nothing', async (method, path, body) => {
  const { call } = await setUp();
  const id = randomUUID();
  await call('PUT', `/${id}`, walk([3]).recording);
  const refused = await call(method, encodeURI(path.replace('ID', id)), body);
  expect([refused.statusCode, refused.json()]).toEqual([400, { error: 'Bad Request' }]);
  expect([await count('recordings'), await count('recording_pieces')]).toEqual([1, 0]);
});

test('bodies are limited, and the longest honest ones fit', async () => {
  const { call } = await setUp();
  const id = randomUUID();
  const latest = 253402300799999;
  const recording = {
    startedAt: latest,
    endedAt: latest,
    segments: Array.from({ length: 5000 }, (_, i) => ({
      cause: i === 0 ? 'START' : 'RESTART',
      startedAt: latest,
      endedAt: latest,
      fixes: 200,
    })),
  };
  expect((await call('PUT', `/${id}`, recording)).statusCode).toBe(200);
  const list = (value: number) => Array<number>(1000).fill(value);
  const long = 1.2345678901234567e-100;
  const piece = {
    time: list(latest),
    lat: list(-long),
    lon: list(-long),
    accuracy: list(long),
    altitude: list(-long),
    altitudeAccuracy: list(long),
    speed: list(long),
    speedAccuracy: list(long),
  };
  expect((await call('PUT', `/${id}/pieces/999`, piece)).statusCode).toBe(200);
  expect((await call('PUT', `/${id}`, 'x'.repeat(512 * 1024 + 1))).statusCode).toBe(413);
  expect((await call('PUT', `/${id}/pieces/0`, 'x'.repeat(256 * 1024 + 1))).statusCode).toBe(413);
});

test('no position, time or id reaches a log or an error, even when the database fails', async () => {
  const { call, lines, records } = await setUp();
  const id = randomUUID();
  const { recording, pieces } = walk([1500]);
  const [first, last] = pieces as [FixPiece, FixPiece];
  // else the checks below prove nothing
  expect(JSON.stringify(first)).toMatch(TRACES);
  expect(JSON.stringify(recording)).toMatch(TRACES);
  const answers = [
    await call('PUT', `/${id}`, recording),
    await call('PUT', `/${id}`, { ...recording, endedAt: recording.endedAt + 0.5 }),
    await call('PUT', `/${id}`, JSON.stringify(recording).slice(0, -1)),
    await call('PUT', `/${id}/pieces/0`, first),
    await call('PUT', `/${id}/pieces/0`, { ...first, lat: first.lon }),
    await call('PUT', `/${id}/pieces/0`, JSON.stringify(first).slice(0, -1)),
    await call('GET', `/${id}`),
    await call('GET', `/${id}x`),
    await call('GET', `/${id}/nowhere`),
    await call('DELETE', `/${randomUUID()}`),
  ];
  await sql`alter table recording_pieces add constraint broken check (position = 0)`;
  onTestFinished(async () => {
    await sql`alter table recording_pieces drop constraint broken`;
  });
  const failed = await call('PUT', `/${id}/pieces/1`, last);
  expect([failed.statusCode, failed.json()]).toEqual([500, { error: 'Internal Server Error' }]);
  expect(
    records().find(({ msg, level }) => msg === 'request failed' && level === 50),
  ).toMatchObject({ err: { code: '23514' } });
  const said = lines.join('') + answers.map(({ body }) => body).join('');
  expect(said).toContain('"route":"/recordings/:id/pieces/:position"');
  expect(said).not.toMatch(TRACES);
  expect(said).not.toContain(id);
});

test('the web build may use it from its own origin, and requests are limited', async () => {
  const { call } = await setUp();
  const preflight = await call('OPTIONS', `/${randomUUID()}`, undefined, {
    origin: 'https://mkfa.example.org',
    'access-control-request-method': 'PUT',
  });
  expect(preflight.headers['access-control-allow-origin']).toBe('https://mkfa.example.org');
  expect(preflight.headers['access-control-allow-methods']).toContain('PUT');
  const statuses = [];
  for (let i = 0; i < 601; i += 1) statuses.push((await call('GET', '', undefined, {})).statusCode);
  expect(statuses.indexOf(429)).toBe(600);
});
