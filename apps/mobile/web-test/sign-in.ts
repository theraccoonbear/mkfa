/**
 * Signs in with the page built for a backend, against the server's own code with stand-ins for the
 * providers. Run by scripts/web-test.sh in a container without network access.
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { startBackend } from '../e2e/backend-stand-in.mts';
import { PROVIDER_HOSTS } from '../e2e/sign-in-hosts.mts';
import { answer } from '../e2e/stand-in.mts';
import { openPage } from './browser.ts';

const [published, root, base, backendUrl] = process.argv.slice(2);
if (!published || !root || base === undefined || !backendUrl) {
  throw new Error('usage: sign-in.ts PUBLISHED_DIRECTORY DIRECTORY BASE_PATH BACKEND');
}

const types: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.png': 'image/png',
};
async function serve(directory: string, base: string, port: number): Promise<string> {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    try {
      if (!pathname.startsWith(`${base}/`)) throw new Error('outside the base path');
      const path = normalize(pathname.slice(base.length)).replace(/\/$/, '/index.html');
      const body = await readFile(join(directory, path));
      response.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/plain' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return `http://127.0.0.1:${port}${base}/`;
}
const app = await serve(root, base, 8080);
const withoutBackend = await serve(published, base, 8082);
const backend = await startBackend(backendUrl, app);
await backend.app.listen({ host: '127.0.0.1', port: Number(new URL(backendUrl).port) });

/** Requests to the backend, without the secrets in some of their paths. */
const asked: string[] = [];
backend.app.server.on('request', ({ method, url = '' }) => {
  if (method !== 'OPTIONS') asked.push(`${method} ${url.replace(/\?.*|(?<=flows\/).*/, '')}`);
});

const page = await openPage('http://127.0.0.1:9222');
const errors: string[] = [];
page.on('Runtime.exceptionThrown', (event) => errors.push(JSON.stringify(event)));
page.on('Runtime.consoleAPICalled', (event: { type: string }) => {
  if (event.type === 'error') errors.push(JSON.stringify(event));
});
/** Whether the provider shows its page and waits, instead of agreeing at once. */
let atProvider = false;
let connected = true;
page.on(
  'Fetch.requestPaused',
  async ({ requestId, request }: { requestId: string; request: { url: string } }) => {
    const { url } = request;
    const toProvider = PROVIDER_HOSTS.some((host) => url.startsWith(`https://${host}/`));
    const fulfil = (responseCode: number, headers: Record<string, string>, body: Buffer) =>
      page.send('Fetch.fulfillRequest', {
        requestId,
        responseCode,
        responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
        body: body.toString('base64'),
      });
    const map = answer(url);
    if (map) {
      const headers = { 'access-control-allow-origin': '*', 'content-type': map.type };
      await fulfil(200, headers, map.body);
    } else if (toProvider && atProvider) {
      await fulfil(200, { 'content-type': 'text/html' }, Buffer.from('<h1>Provider</h1>'));
    } else if (toProvider) {
      const { status, headers } = await backend.providers.handle(new Request(url));
      await fulfil(status, { location: headers.get('location') ?? '' }, Buffer.alloc(0));
    } else if (url.startsWith(backendUrl) && !connected) {
      await page.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    } else if (
      /^(blob|data):/.test(url) ||
      [app, withoutBackend, backendUrl].some((known) => url.startsWith(known))
    ) {
      await page.send('Fetch.continueRequest', { requestId });
    } else {
      errors.push(`unexpected request: ${url}`);
      await page.send('Fetch.failRequest', { requestId, errorReason: 'AccessDenied' });
    }
  },
);
for (const domain of ['Runtime', 'Page', 'Fetch']) await page.send(`${domain}.enable`);

const size = (width: number, height: number) =>
  page.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
async function open(to: string) {
  // By way of an empty page, because another fragment alone does not load the page again.
  for (const url of ['about:blank', to]) {
    const loaded = new Promise<void>((resolve) => page.on('Page.loadEventFired', () => resolve()));
    await page.send('Page.navigate', { url });
    await loaded;
  }
}
/** A page that is just being left cannot be asked, so its errors count as "not yet". */
async function becomes(expression: string, expected: unknown, what: string) {
  let value: unknown;
  for (let tries = 0; tries < 40; tries++) {
    value = await page.evaluate(expression).catch(() => undefined);
    if (JSON.stringify(value) === JSON.stringify(expected)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.deepEqual(value, expected, what);
}
const text = (part: string) => `!!document.body?.innerText.includes(${JSON.stringify(part)})`;
const shows = (part: string) => becomes(text(part), true, `the page says "${part}"`);
const buttons = `[...document.querySelectorAll('[role=button]')]
  .filter((button) => getComputedStyle(button).visibility === 'visible')`;
const labels = `${buttons}.map((button) => button.ariaLabel ?? button.textContent)`;
const press = (label: string) =>
  becomes(
    `((button) => (button?.click(), !!button))(${buttons}.find((button) =>
      (button.ariaLabel ?? button.textContent) === ${JSON.stringify(label)}))`,
    true,
    `the button "${label}" is there`,
  );
const stored = `[localStorage.getItem('mkfa-session')?.length ?? 0, sessionStorage.length]`;
async function look(name: string) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`build/web-test-${name}.png`, Buffer.from(String(data), 'base64'));
}
const collected = () => asked.filter((request) => request === 'POST /auth/sessions').length;

try {
  await size(390, 844);

  // What is published has no backend, and says nothing about signing in.
  await open(`${withoutBackend}#/recordings`);
  await shows('Open GPX file');
  assert.equal(await page.evaluate(`${labels}.includes('Account')`), false, 'no account');
  await open(`${withoutBackend}#/account`);
  await shows('Who owns this land?');

  // The one quiet place, and nothing asked before it is opened.
  await open(app);
  await shows('Who owns this land?');
  assert.equal(await page.evaluate(`${labels}.includes('Account')`), false, 'not on the map');
  await press('Recordings');
  await becomes(`${labels}.at(-1)`, 'Account', 'below everything else in the list');
  await look('account-link');
  assert.deepEqual(asked, [], 'the backend is not asked before');
  await press('Account');
  await shows('mkfa works without an account');
  await becomes(
    labels,
    ['Back', 'Continue with Google', 'Continue with Facebook', 'Continue with GitHub'],
    'the providers that the backend offers',
  );
  await look('account-signed-out');

  // Declined, and failed.
  backend.providers.authorizeError = 'access_denied';
  await press('Continue with Facebook');
  await shows('Facebook was not allowed to confirm who you are');
  await look('account-declined');
  backend.providers.authorizeError = 'server_error';
  await press('Continue with GitHub');
  await shows('That did not work with GitHub');
  backend.providers.authorizeError = undefined;
  assert.equal(collected(), 0, 'nothing to collect');
  assert.equal(await backend.count('accounts'), 0);

  // A return that nobody here has asked for.
  await open(`${app}?state=${'x'.repeat(43)}&code=${'y'.repeat(43)}`);
  await shows('Who owns this land?');
  await becomes('location.href', app, 'the address is cleaned');
  assert.equal(collected(), 0, 'a foreign code is not used');

  // Left at the provider and begun again with another one.
  await open(`${app}#/account`);
  atProvider = true;
  await press('Continue with Google');
  await shows('Provider');
  await page.evaluate('history.back()');
  await shows('mkfa works without an account');
  atProvider = false;
  await press('Continue with GitHub');
  await shows('You are signed in.');
  await shows('Ways to sign in');
  await becomes('location.href', `${app}#/account`, 'no code is left in the address');
  await becomes(stored, [43, 0], 'the session is kept and the attempt is not');
  assert.equal(collected(), 1);
  assert.deepEqual([await backend.count('accounts'), await backend.count('sessions')], [1, 1]);
  assert.equal(await page.evaluate(text('Remove')), false, 'the only one cannot be removed');
  await look('account-signed-in');
  await size(844, 390);
  await look('account-signed-in-landscape');
  await size(390, 844);

  // Still signed in after the page was closed.
  await open(`${app}#/account`);
  await shows('You are signed in.');

  // Another provider: declined, linked, removed.
  backend.providers.authorizeError = 'access_denied';
  await press('Continue with Google');
  await shows('Google was not allowed');
  await shows('You are signed in.');
  backend.providers.authorizeError = undefined;
  await press('Continue with Google');
  await shows('You can now sign in with Google too.');
  assert.deepEqual([await backend.count('accounts'), await backend.count('identities')], [1, 2]);
  await look('account-linked');
  await press('Remove GitHub');
  await shows('GitHub is removed.');
  await shows('sign out everywhere');
  assert.equal(await backend.count('identities'), 1);

  // An identity of somebody else.
  await backend.sql`with other as (insert into accounts default values returning id)
    insert into identities (provider, subject, account_id)
    select 'facebook', '2', id from other`;
  backend.providers.user = '2';
  await press('Continue with Facebook');
  await shows('That Facebook account belongs to another account of mkfa.');
  backend.providers.user = '9007199254740001';
  await look('account-conflict');

  // The session ends elsewhere.
  await backend.sql`update sessions set expires_at = now() - interval '1 second'`;
  await open(`${app}#/account`);
  await shows('Your sign-in has ended.');
  await becomes(stored, [0, 0], 'it is not kept any longer');
  await look('account-ended');

  // Out here, without a connection, and everywhere.
  await press('Continue with Google');
  await shows('Ways to sign in');
  assert.equal(await backend.count('accounts'), 2, 'the same account again');
  await press('Sign out');
  await shows('You are signed out. Your recordings are still on this device.');
  await becomes(stored, [0, 0], 'signed out');
  await press('Continue with Google');
  await shows('Ways to sign in');
  connected = false;
  await press('Sign out everywhere');
  await shows('The server cannot be reached.');
  await becomes(stored, [43, 0], 'still signed in');
  await press('Sign out');
  await shows('The server could not be told.');
  await look('account-offline');
  connected = true;
  await press('Continue with Google');
  await shows('Ways to sign in');
  await press('Sign out everywhere');
  await shows('You are signed out on all devices.');
  const [left] =
    await backend.sql`select count(*)::int as n from sessions where expires_at > now()`;
  assert.equal(left?.n, 0, 'also the session that the server could not be told about');

  // The account.
  await press('Continue with Google');
  await shows('Ways to sign in');
  await press('Delete account');
  await shows('Delete your account for good');
  await look('account-delete');
  await press('Keep');
  await press('Delete account');
  await press('Delete');
  await shows('Your account is deleted.');
  await becomes(stored, [0, 0], 'signed out with it');
  assert.equal(await backend.count('accounts'), 1, "only somebody else's is left");
  await press('Back');
  await shows('Open GPX file');

  assert.deepEqual(errors, [], 'the page logged errors');
  console.log('sign-in: ok');
} catch (error) {
  await look('sign-in-failed').catch(() => undefined);
  console.error(
    await page.evaluate('document.body.innerText').catch(() => undefined),
    errors,
    asked,
  );
  throw error;
} finally {
  await page.close();
  await backend.stop();
}
process.exit();
