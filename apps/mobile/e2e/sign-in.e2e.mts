/**
 * Signing in with the system's browser, whose redirect opens the app. The backend is the server's
 * own code in this process, with stand-ins for the providers; the device takes this machine for
 * all of them.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { startBackend } from './backend-stand-in.mts';
import {
  adb,
  airplane,
  APP,
  appPid,
  back,
  open,
  reachTiles,
  read,
  replaceDatabase,
  screenshot,
  see,
  shell,
  standIn,
  tap,
  until,
} from './device.mts';
import { BACKEND_HOST, PROVIDER_HOSTS, SIGN_IN_HOSTS } from './sign-in-hosts.mts';

const RETURN = `${APP}:/signed-in`;
const PORT = 8443;
const work = join(import.meta.dirname, '../../../build/emulator/sign-in');

/**
 * Two short walks, so that the end of the list is in view: the 1,000 recordings that
 * history.e2e.mts leaves would put the link out of reach, where Android does not report it.
 * Computed, not recorded: straight north from Devil's Lake State Park, one fix a second.
 */
async function createDatabase(file: string) {
  await rm(file, { force: true });
  const database = new DatabaseSync(file);
  database.exec(await readFile(join(import.meta.dirname, 'schema-1.sql'), 'utf8'));
  const recording = database.prepare('INSERT INTO recording VALUES (?, ?, ?)');
  const segment = database.prepare("INSERT INTO segment VALUES (?, ?, 'START', ?, ?)");
  const fix = database.prepare(
    'INSERT INTO fix (segment_id, time, lat, lon, accuracy) VALUES (?, ?, ?, ?, 4)',
  );
  for (const id of [1, 2]) {
    const start = Date.UTC(2026, 5, 1, 12) + id * 3_600_000;
    recording.run(id, start, start + 120_000);
    segment.run(id, id, start, start + 120_000);
    for (let i = 0; i <= 120; i++) fix.run(id, start + i * 1000, 43.418 + i * 0.00001, -89.745);
  }
  database.close();
}

await airplane(false);
await createDatabase(join(work, '../sign-in.db'));
await replaceDatabase(join(work, '../sign-in.db'));
await standIn(work);
const backend = await startBackend(`https://${BACKEND_HOST}`, RETURN);
/**
 * Paths without queries, which have secrets, of the requests about signing in. The map's requests
 * come here too, since this server takes the device's port 443.
 */
const asked: string[] = [];
/** Set while the provider's page is open and the user has not agreed yet. */
let holding: Promise<void> | undefined;
const server = createServer(
  { key: readFileSync(join(work, 'server.key')), cert: readFileSync(join(work, 'server.pem')) },
  (request, response) => {
    const host = request.headers.host ?? '';
    const [path = ''] = (request.url ?? '').split('?');
    if (SIGN_IN_HOSTS.includes(host)) {
      asked.push(`${request.method} ${host}${path.replace(/(?<=flows\/).*/, '')}`);
    }
    if (host === BACKEND_HOST) return backend.app.routing(request, response);
    if (!PROVIDER_HOSTS.includes(host) || path === '/favicon.ico') {
      return void response.writeHead(404).end();
    }
    void Promise.resolve(holding).then(async () => {
      const answer = await backend.providers.handle(new Request(`https://${host}${request.url}`));
      response.writeHead(answer.status, { location: answer.headers.get('location') ?? '' }).end();
    });
  },
);
await new Promise<void>((resolve) => server.listen(PORT, resolve));
await adb('reverse', 'tcp:443', `tcp:${PORT}`);
await reachTiles();
after(async () => {
  const log = await adb('logcat', '-d', '-b', 'main,system,crash,events');
  await writeFile(join(work, '../sign-in-device.log'), log);
  server.close();
  server.closeAllConnections();
  await adb('reverse', '--remove', 'tcp:443');
  await backend.stop();
});

const collected = () => asked.filter((line) => line.endsWith('/auth/sessions')).length;
const openList = async () => {
  await open();
  await tap('Recordings');
  await see('Open GPX file');
};
const openAccount = async () => {
  await openList();
  await tap('Account');
};
const shown = async (text: string, name: string) => {
  try {
    await see(text);
  } finally {
    await screenshot(`sign-in-${name}`);
  }
};

test('nothing is asked before the account is opened, and then the providers are offered', async () => {
  await openList();
  try {
    await read('Account');
  } finally {
    await screenshot('sign-in-link');
  }
  assert.deepEqual(asked, []);
  await tap('Account');
  await shown('Continue with Google', 'offered');
});

test('a sign-in that is declined comes back to the app', async () => {
  backend.providers.authorizeError = 'access_denied';
  await tap('Continue with Google');
  await shown('Google was not allowed to confirm who you are.*', 'declined');
  backend.providers.authorizeError = undefined;
  assert.equal(collected(), 0);
});

test('a return that was not asked for changes nothing', async () => {
  const query = `state=${'x'.repeat(43)}&code=${'y'.repeat(43)}`;
  await shell(`am start -W -a android.intent.action.VIEW -d "${RETURN}?${query}"`);
  await see('You are not signed in.*');
  assert.equal(collected(), 0);
});

test('the browser gives the result to an app that Android has ended meanwhile', async () => {
  let agree = () => {};
  holding = new Promise((resolve) => (agree = resolve));
  await tap('Continue with GitHub');
  await until('the page of the provider', async () =>
    asked.includes('GET github.com/login/oauth/authorize'),
  );
  await screenshot('sign-in-provider');
  const before = await appPid();
  await shell(`kill -9 ${before}`);
  await until('the app to be gone', async () => (await appPid()) !== before);
  holding = undefined;
  agree();
  await shown('You are signed in\\.', 'signed-in');
  await see('GitHub');
  assert.equal(collected(), 1);
  assert.deepEqual([await backend.count('accounts'), await backend.count('sessions')], [1, 1]);
});

test('the session outlives the app, and its token is readable in no file and in no log', async () => {
  const headers: string[] = [];
  server.on('request', ({ headers: { authorization } }) => {
    if (authorization) headers.push(authorization);
  });
  await shell(`am force-stop ${APP}`);
  await openAccount();
  await see('You are signed in\\.');
  const token = await until('a request with the session', async () => headers[0]?.slice(7));
  assert.match(token, /^[\w-]{43}$/);
  assert.notEqual(await shell(`ls /data/data/${APP}/shared_prefs/SecureStore.xml`), '');
  assert.equal(await shell(`grep -rlF -- '${token}' /data/data/${APP} || true`), '');
  assert(!(await adb('logcat', '-d', '-b', 'main,system,crash,events')).includes(token));
});

test('another provider is linked, and the same account is found with it', async () => {
  await tap('Continue with Google');
  await shown('You can now sign in with Google too\\.', 'linked');
  assert.deepEqual([await backend.count('accounts'), await backend.count('identities')], [1, 2]);
  await tap('Sign out everywhere');
  await see('You are signed out on all devices.*');
  assert.equal(await backend.count('sessions'), 0);
  await tap('Continue with Google');
  await see('You are signed in\\.');
  assert.equal(await backend.count('accounts'), 1);
});

test('a session that has ended is dropped', async () => {
  await backend.sql`delete from sessions`;
  await back();
  await tap('Account');
  await shown('Your sign-in has ended.*', 'ended');
  await tap('Continue with Google');
  await see('You are signed in\\.');
});

test('deleting the account leaves the recordings', async () => {
  await tap('Delete account');
  await tap('Delete');
  await shown('Your account is deleted.*', 'deleted');
  assert.equal(await backend.count('accounts'), 0);
  await back();
  await see('.* kilometres, .*');
});
