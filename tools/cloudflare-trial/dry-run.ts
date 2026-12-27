// Runs deploy, measure and remove with the real wrangler against a stand-in for
// Cloudflare on this machine. It keeps what wrangler uploads and runs it in
// workerd. Its CPU times are elapsed time, and its CPU limit is made up.
// Usage: node dry-run.ts (see trial.sh)
/* eslint-disable @typescript-eslint/no-non-null-assertion -- a missing value ends the run */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rootCertificates } from 'node:tls';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { MOST_REQUESTS, NAME, SECRET_HEADER } from './contract.ts';

const here = import.meta.dirname;
const dir = mkdtempSync(join(tmpdir(), 'cloudflare-trial-'));
// workerd does not start without root certificates, and the image has none outside Node
process.env.SSL_CERT_FILE = join(dir, 'roots.pem');
writeFileSync(process.env.SSL_CERT_FILE, rootCertificates.join('\n'));

/** Steps of the busy loop that the stand-in refuses. */
const MOST_STEPS = 3e7;
const OTHER = 'another-project';

interface Metadata {
  readonly main_module: string;
  readonly compatibility_date: string;
  readonly compatibility_flags: string[];
  readonly bindings: Record<string, string>[];
  readonly migrations: { readonly new_tag: string; readonly steps: object[] };
  readonly observability: { readonly enabled: boolean };
}

let worker: Miniflare | undefined;
let metadata: Metadata | undefined;
let subdomain = { enabled: false, previews_enabled: false };
let keepsObjects = false;
let sent = 0;
/** Requests that the Worker let through. */
let passed = 0;
let seriesSent = 0;
const calls: string[] = [];
const unknown: string[] = [];
const logs = new Set<Duplex>();
const startedAt = new Map<string, number>();

function report(item: Record<string, unknown> & { event: { request: { url: string } } }) {
  const id = new URL(item.event.request.url).searchParams.get('id') ?? '';
  const ms = Math.round(performance.now() - (startedAt.get(id) ?? performance.now()));
  // indented and in one message each, as the live log sends them
  const text = JSON.stringify({ ...item, cpuTime: ms, wallTime: ms });
  const size = Buffer.alloc(4, Buffer.from([0x81, 126, 0, 0]));
  size.writeUInt16BE(Buffer.byteLength(text), 2);
  for (const log of logs) log.write(Buffer.concat([size, Buffer.from(text)]));
}

/** A notice of the live log about itself; the wording is made up. */
function say(type: string) {
  const text = JSON.stringify({ event: { type, message: `stand-in: ${type}` } });
  for (const log of logs)
    log.write(Buffer.concat([Buffer.from([0x81, text.length]), Buffer.from(text)]));
}

async function start(form: FormData): Promise<void> {
  const uploaded = JSON.parse(String(await textOf(form.get('metadata')!))) as Metadata;
  metadata = uploaded;
  const secret = uploaded.bindings.find(({ type }) => type === 'secret_text');
  await worker?.dispose();
  worker = new Miniflare(
    convertV4MiniflareOptions({
      telemetry: { enabled: false },
      handleStructuredLogs: () => undefined,
      workers: [
        {
          name: NAME,
          modules: [
            {
              type: 'ESModule',
              path: uploaded.main_module,
              contents: await textOf(form.get(uploaded.main_module)!),
            },
          ],
          compatibilityDate: uploaded.compatibility_date,
          compatibilityFlags: uploaded.compatibility_flags,
          bindings: { [secret!.name!]: secret!.text! },
          durableObjects: { ACCOUNT: { className: 'Account', useSQLite: true } },
          tails: ['log'],
        },
        {
          name: 'log',
          modules: true,
          compatibilityDate: uploaded.compatibility_date,
          script:
            'export default { tail: (items, env) => ' +
            "env.SINK.fetch('http://log', { method: 'POST', body: JSON.stringify(items) }) }",
          serviceBindings: {
            SINK: (async (request: Request) => {
              for (const item of (await request.json()) as []) report(item);
              return new Response(null);
            }) as never,
          },
        },
      ],
    }),
  );
  await worker.ready;
}

const textOf = (part: File | string) => (typeof part === 'string' ? part : part.text());

async function bodyOf(request: IncomingMessage): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return new Uint8Array(Buffer.concat(chunks));
}

const account = 'a'.repeat(32);
const workers = `/client/v4/accounts/${account}/workers`;
const script = `${workers}/scripts/${NAME}`;

/** The part of Cloudflare's API that the three steps use. */
async function api(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url!, 'http://localhost');
  const call = `${request.method} ${url.pathname}`;
  calls.push(call);
  const answer = (result: unknown, status = 200, errors: object[] = []) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({ success: status === 200, errors, messages: [], result, result_info: {} }),
    );
  };
  const missing = () => answer(null, 404, [{ code: 10007, message: 'This Worker does not exist' }]);
  const body = await bodyOf(request);
  const there = metadata !== undefined;
  switch (call) {
    case 'GET /client/v4/user/tokens/verify':
      return answer({ id: 't', status: 'active' });
    case 'GET /client/v4/user':
      return answer({ id: 'u', email: 'nobody@example.org' });
    case 'GET /client/v4/accounts':
      return answer([{ id: account, name: 'Stand-in' }]);
    case 'GET /client/v4/memberships':
      return answer([{ id: 'm', account: { id: account, name: 'Stand-in' }, roles: [] }]);
    case `GET ${workers}/subdomain`:
      return answer({ subdomain: 'stand-in' });
    case `GET ${workers}/scripts`:
      return answer([{ id: OTHER }, ...(there ? [{ id: NAME }] : [])]);
    case `GET ${workers}/durable_objects/namespaces`:
      return answer([
        { id: '1', script: OTHER, class: 'Account' },
        ...(there || keepsObjects ? [{ id: '2', script: NAME, class: 'Account' }] : []),
      ]);
    case `GET ${workers}/services/${NAME}`:
      if (!there) return missing();
      return answer({
        id: NAME,
        default_environment: { script: { tag: 'tag', tags: [], last_deployed_from: 'wrangler' } },
      });
    case `GET ${workers}/workers/${NAME}`:
      return there ? answer({ id: 'tag', name: NAME, subdomain }) : missing();
    case `GET ${script}/subdomain`:
      return there ? answer(subdomain) : missing();
    case `POST ${script}/subdomain`:
      subdomain = JSON.parse(Buffer.from(body).toString()) as typeof subdomain;
      return answer(subdomain);
    case `GET ${script}/secrets`:
      return there ? answer([{ name: 'TRIAL_SECRET', type: 'secret_text' }]) : missing();
    case `PUT ${script}`: {
      const type = request.headers['content-type']!;
      await start(await new Response(body, { headers: { 'content-type': type } }).formData());
      return answer({ id: NAME, tag: 'tag', deployment_id: 'b'.repeat(32), startup_time_ms: 1 });
    }
    case `GET ${script}/deployments`:
      return there ? answer({ deployments: [] }) : missing();
    case `GET ${script}/settings`:
      return there ? answer({ bindings: metadata!.bindings }) : missing();
    case `POST ${script}/tails`:
      return answer({
        id: 'tail',
        url: `ws://127.0.0.1:${port(control)}/`,
        expires_at: new Date(Date.now() + 3.6e6).toISOString(),
      });
    case `DELETE ${script}/tails/tail`:
      return answer(null);
    case `GET ${script}/references`:
      return answer({ durable_objects: [], services: { incoming: [] }, dispatch_outbounds: [] });
    case `GET ${workers}/tails/by-consumer/${NAME}`:
      return answer([]);
    case `DELETE ${workers}/workers/${NAME}`:
      await worker?.dispose();
      worker = metadata = undefined;
      return answer(null);
    case `GET /client/v4/accounts/${account}/containers/applications`:
    case `GET /client/v4/accounts/${account}/storage/kv/namespaces`:
      return answer([]);
    default:
      unknown.push(call);
      return missing();
  }
}

/** The address on workers.dev. */
async function edge(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const body = await bodyOf(request);
  if (!worker) {
    response.writeHead(404).end();
    return;
  }
  sent += 1;
  const url = new URL(request.url!, await worker.ready);
  if (url.pathname === '/discard' && url.searchParams.get('name')?.endsWith('-series')) {
    if (++seriesSent === 1) say('overload');
    if (seriesSent === 2) say('overload-stop');
  }
  startedAt.set(url.searchParams.get('id') ?? '', performance.now());
  const steps = Number(/^\/object\/spin\/(\d+)$/.exec(url.pathname)?.[1] ?? 0);
  if (steps > MOST_STEPS) {
    const event = { request: { url: url.href } };
    const limit = { request: { url: url.href.replace(url.pathname, '/limit') } };
    report({ event: limit, outcome: 'ok', executionModel: 'durableObject', logs: [] });
    report({ event, outcome: 'exceededCpu', executionModel: 'durableObject', logs: [] });
    report({ event, outcome: 'ok', executionModel: 'stateless', logs: [] });
    response.writeHead(500).end('Error: the stand-in ended the object for its CPU time');
    return;
  }
  const headers = { ...request.headers };
  delete headers.host;
  delete headers.connection;
  const answer = await fetch(url, {
    method: request.method!,
    headers: headers as Record<string, string>,
    ...(body.length > 0 && { body }),
  });
  if (answer.status !== 404 && answer.status !== 429) passed += 1;
  response.writeHead(answer.status).end(Buffer.from(await answer.arrayBuffer()));
}

const serve = (handler: typeof api) =>
  createServer((request, response) => {
    handler(request, response).catch((error: unknown) => {
      console.error(error);
      response.writeHead(500).end();
    });
  });
const port = (server: ReturnType<typeof serve>) => (server.address() as AddressInfo).port;
const listening = (server: ReturnType<typeof serve>) =>
  new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const control = serve(api);
const site = serve(edge);
// By hand, because wrangler sends a frame without a mask, which the package ws refuses.
control.on('upgrade', (request, socket) => {
  const key = `${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`;
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: upgrade\r\n' +
      'sec-websocket-protocol: trace-v1\r\n' +
      `sec-websocket-accept: ${createHash('sha1').update(key).digest('base64')}\r\n\r\n`,
  );
  logs.add(socket);
  socket.on('close', () => logs.delete(socket));
  socket.on('error', () => logs.delete(socket));
  // a ping gets its own words back, anything else is of no interest
  socket.on('data', (data: Buffer) => {
    if ((data[0]! & 0x0f) !== 9) return;
    const words = data
      .subarray(6, 6 + (data[1]! & 0x7f))
      .map((byte, i) => byte ^ data[2 + (i % 4)]!);
    socket.write(Buffer.concat([Buffer.from([0x8a, words.length]), words]));
  });
});
await listening(control);
await listening(site);
const origin = `http://127.0.0.1:${port(site)}`;

function step(name: string, settings: Record<string, string> = {}) {
  console.log(`\n--- ${name} ${JSON.stringify(settings)}`);
  return new Promise<{ code: number | null; output: string }>((done) => {
    const child = spawn(process.execPath, [join(here, 'trial.ts'), name], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        CLOUDFLARE_API_BASE_URL: `http://127.0.0.1:${port(control)}/client/v4`,
        CLOUDFLARE_API_TOKEN: 'stand-in',
        WRANGLER_SEND_METRICS: 'false',
        WRANGLER_SEND_ERROR_REPORTS: 'false',
        TRIAL_STATE: dir,
        TRIAL_ORIGIN: origin,
        ROUNDS: '1',
        IDLE_SECONDS: '1',
        WARM_UP: '10',
        SERIES: '10',
        SPACING_MS: '20',
        COOL_DOWN_SECONDS: '1',
        ...settings,
      },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (text: string) => {
        output += text;
        process.stdout.write(text);
      });
    }
    child.on('close', (code) => done({ code, output }));
  });
}

try {
  // before anything is there
  assert.ok(/There is no mkfa-trial/.test((await step('remove')).output));

  assert.equal((await step('deploy')).code, 0);
  assert.deepEqual(subdomain, { enabled: true, previews_enabled: false });
  assert.deepEqual(metadata!.bindings.map(({ type, name }) => `${type} ${name}`).sort(), [
    'durable_object_namespace ACCOUNT',
    'secret_text TRIAL_SECRET',
  ]);
  assert.deepEqual(metadata!.migrations.steps, [{ new_sqlite_classes: ['Account'] }]);
  assert.equal(metadata!.observability.enabled, false);

  const { TRIAL_SECRET: secret } = JSON.parse(readFileSync(join(dir, 'secrets.json'), 'utf8'));
  const status = async (path: string, given?: string) => {
    const headers = given === undefined ? {} : { [SECRET_HEADER]: given };
    return (await fetch(`${origin}/${path}`, { headers })).status;
  };
  assert.equal(await status('discard'), 404, 'without the secret');
  assert.equal(await status('discard', 'x'), 404, 'a short secret');
  assert.equal(await status('discard', 'x'.repeat(secret.length)), 404, 'a wrong secret');
  assert.equal(await status('discard', secret), 200, 'the secret');
  for (const path of [
    'land',
    'callback/google',
    'd1/session',
    'limit',
    'object/begin',
    'object/clear?name=limit',
    'object/fixes/-/0?name=walk-1',
  ]) {
    assert.equal(await status(path, secret), 404, path);
  }

  sent = 0;
  const { code, output } = await step('measure');
  assert.equal(code, 0);
  assert.ok(/Missing in the live log: 0 of/.test(output));
  assert.ok(/exceededCpu \| 500/.test(output));
  assert.ok(/The next request to the same object: status 200/.test(output));
  assert.ok(/in the next ones: true, true, true/.test(output));
  assert.ok(output.includes(`\n${sent} requests to the Worker`));
  assert.ok(!output.includes(secret));
  assert.ok(/The measurement takes up to \d+ min and is stopped after \d+ min/.test(output));
  assert.ok(
    /Live log: notices 1 overload, 1 overload-stop; \d+ lines of error output/.test(output),
  );
  const notices = readFileSync(join(dir, 'tail-errors.log'), 'utf8');
  assert.ok(/notice overload: stand-in: overload\n/.test(notices));
  assert.ok(!notices.includes(secret));

  for (let refused = false; !refused;) {
    const many = Array.from({ length: 20 }, () => status('discard', secret));
    refused = (await Promise.all(many)).every((code) => code === 429);
    assert.ok(passed <= MOST_REQUESTS, 'the total limit holds');
  }
  assert.equal(passed, MOST_REQUESTS);
  assert.ok(/its total limit is reached/.test((await step('measure')).output));

  keepsObjects = true;
  const kept = await step('remove');
  assert.equal(kept.code, 1);
  assert.ok(/still there: its objects/.test(kept.output));
  keepsObjects = false;
  assert.equal((await step('deploy')).code, 0);
  const removed = await step('remove');
  assert.equal(removed.code, 0);
  assert.ok(/Removed and checked/.test(removed.output));
  assert.notEqual((await step('measure')).code, 0, 'nothing to measure');

  assert.deepEqual(unknown, [], 'calls that the stand-in does not know');
  assert.ok(
    calls.every((call) => call.startsWith('GET ') || call.includes(NAME)),
    'nothing but mkfa-trial is changed',
  );
  console.log(`\nThe dry run is complete. Calls of the API:\n${[...new Set(calls)].join('\n')}`);
} finally {
  await worker?.dispose();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
