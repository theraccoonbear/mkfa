import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { authorize, collect, SERVER, statuses, tokenOf } from '../auth/stack-app.ts';
import { TRACES, walk } from './track.ts';

// Uploads and downloads against the running stack. scripts/stack-test.sh runs
// this in steps, breaks the server between them, and compares what it prints.
const STATE = '/tmp/recordings.json';
const HOURS_12 = [20_000, 0, 23_000, 200];
const five = [0, 1, 2, 3, 4];

const signIn = async (user: number) => tokenOf(await collect(await authorize('google', user)));
const client =
  (token: string) =>
  (method: string, path: string, body?: object): Promise<Response> =>
    fetch(`${SERVER}/recordings${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
const json = async <T>(response: Promise<Response>) => (await response).json() as Promise<T>;
interface Changes {
  changes: { id: string; deleted: boolean }[];
  cursor: string;
  more: boolean;
}
const newState = async () => ({ token: await signIn(11), id: randomUUID() });

/** Prints when 20 pieces are there and sends them again until the server is gone. */
async function begin() {
  const { token, id } = await newState();
  await writeFile(STATE, JSON.stringify({ token, id }));
  const call = client(token);
  const { recording, pieces } = walk(HOURS_12);
  await call('PUT', `/${id}`, recording);
  for (let sent = 0; ; sent += 1) {
    if (sent === 20) console.log('20 pieces sent');
    try {
      const { status } = await call('PUT', `/${id}/pieces/${sent % 20}`, pieces[sent % 20]);
      if (status >= 500) return;
    } catch {
      return;
    }
    if (sent > 20) await sleep(50);
  }
}

async function finish() {
  const { token, id } = JSON.parse(await readFile(STATE, 'utf8')) as { token: string; id: string };
  const call = client(token);
  const { recording, pieces } = walk(HOURS_12);
  const { missing } = await json<{ missing: number[] }>(call('PUT', `/${id}`, recording));
  console.log('missing after the crash:', missing.length, 'from', missing[0]);
  for (const n of missing.slice(0, -1)) await call('PUT', `/${id}/pieces/${n}`, pieces[n]);
  console.log('not visible yet:', (await call('GET', `/${id}`)).status);
  const last = missing.at(-1) ?? 0;
  const ends = five.map(() => call('PUT', `/${id}/pieces/${last}`, pieces[last]));
  console.log('last piece, five times at once:', statuses(await Promise.all(ends)));
  const { changes, cursor } = await json<Changes>(call('GET', ''));
  console.log('changes:', changes.length, 'cursor:', cursor);
  let same = isDeepStrictEqual(await json(call('GET', `/${id}`)), recording);
  for (const [n, piece] of pieces.entries())
    same &&= isDeepStrictEqual(await json(call('GET', `/${id}/pieces/${n}`)), piece);
  console.log('12 hours in', pieces.length, 'pieces come back the same:', same);
}

async function races() {
  const token = await signIn(12);
  const call = client(token);
  const { recording, pieces } = walk([1500]);

  const once = randomUUID();
  const begun = await Promise.all(five.map(() => call('PUT', `/${once}`, recording)));
  console.log('one upload, begun five times at once:', statuses(begun));
  const both = await Promise.all([0, 1].map((n) => call('PUT', `/${once}/pieces/${n}`, pieces[n])));
  const completing = (
    await Promise.all(both.map((r) => json<{ complete: boolean }>(Promise.resolve(r))))
  ).filter(({ complete }) => complete).length;
  console.log('both pieces at once, completed by:', completing);

  // Another device follows the cursor while recordings are completed and deleted.
  const ids = Array.from({ length: 40 }, () => randomUUID());
  const short = walk([3]);
  let writing = true;
  const seen = new Map<string, boolean>();
  let heard = 0;
  let cursor = '0';
  const poll = async () => {
    const response = await call('GET', `?after=${cursor}`);
    if (response.status !== 200) throw new Error(`the changes answer ${response.status}`);
    const page = (await response.json()) as Changes;
    for (const { id, deleted } of page.changes) seen.set(id, deleted);
    heard += page.changes.length;
    cursor = page.cursor;
  };
  const follow = async () => {
    while (writing) {
      await poll();
      // The server refuses more than 600 requests a minute.
      await sleep(50);
    }
    await poll();
  };
  const write = async (id: string, n: number) => {
    await call('PUT', `/${id}`, short.recording);
    await call('PUT', `/${id}/pieces/0`, short.pieces[0]);
    if (n % 2 === 0) await call('DELETE', `/${id}`);
  };
  const following = follow();
  for (let at = 0; at < ids.length; at += 8)
    await Promise.all(ids.slice(at, at + 8).map((id, k) => write(id, at + k)));
  writing = false;
  await following;
  const all = await json<Changes>(call('GET', ''));
  const right = all.changes.every(({ id, deleted }) => seen.get(id) === deleted);
  console.log('followed while written:', seen.size, 'right:', right && all.cursor === cursor);
  console.log('nothing heard twice:', heard <= Number(cursor));

  // A deletion at the same moment as the last piece wins, whichever comes first.
  const ends = [];
  for (const id of five.map(() => randomUUID())) {
    await call('PUT', `/${id}`, short.recording);
    await Promise.all([call('PUT', `/${id}/pieces/0`, short.pieces[0]), call('DELETE', `/${id}`)]);
    ends.push(await call('PUT', `/${id}`, short.recording));
  }
  console.log('deleted while completed:', statuses(ends));
}

/** The account goes while its uploads are running. */
async function leave() {
  for (const user of [11, 12]) {
    const token = await signIn(user);
    const call = client(token);
    const { recording, pieces } = walk([5000]);
    const id = randomUUID();
    await call('PUT', `/${id}`, recording);
    const uploads = pieces.map((piece, n) => call('PUT', `/${id}/pieces/${n}`, piece));
    const headers = { authorization: `Bearer ${token}` };
    const deleted = await fetch(`${SERVER}/auth/account`, { method: 'DELETE', headers });
    const strange = (await Promise.all(uploads)).filter(
      ({ status }) => ![200, 401].includes(status),
    );
    console.log('account deleted:', deleted.status, 'uploads failed otherwise:', strange.length);
    console.log('afterwards:', (await call('GET', '')).status);
  }
}

/** Whether what comes on stdin has any position or time of these recordings. */
async function traces() {
  let text = '';
  for await (const part of process.stdin) text += String(part);
  console.log(TRACES.test(JSON.stringify(walk([1]))), TRACES.test(text));
}

const steps: Record<string, () => Promise<void>> = { begin, finish, races, leave, traces };
await steps[process.argv[2] ?? '']?.();
