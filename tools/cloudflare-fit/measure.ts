// Measures the CPU time and storage of worker.ts in workerd, run by miniflare
// without an account, and prints Markdown tables (ADR-1055).
// Usage: make cloudflare-fit [ONLY='part of a name'] [PROCESSES=8]
/* eslint-disable @typescript-eslint/no-non-null-assertion -- a missing value ends the measurement */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';
import { rootCertificates } from 'node:tls';
import { deflateRawSync, gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { FixPiece } from '../../packages/core/src/recording.ts';
import { createProvider } from '../../server/src/auth/providers.ts';
import { CLIENTS, StandIn } from '../../server/test/auth/stand-in.ts';
import { LANDMARKS } from '../../server/test/land/landmarks.ts';
import { walk } from '../../server/test/recordings/track.ts';

/** Fresh processes, for the first request to new code; and requests to code that has run often. */
const PROCESSES = Number(process.env.PROCESSES || 8);
const WARM_UP = 150;
const WARM = 60;
const FORMS = ['text', 'packed', 'deflated', 'text-deflated'];
const PIECE = 1000;

const here = import.meta.dirname;
// workerd does not start without root certificates, and the image has none outside Node
process.env.SSL_CERT_FILE = join(tmpdir(), 'roots.pem');
writeFileSync(process.env.SSL_CERT_FILE, rootCertificates.join('\n'));

const bundle = await build({
  entryPoints: [join(here, 'worker.ts')],
  bundle: true,
  write: false,
  minify: true,
  format: 'esm',
  target: 'es2023',
  external: ['cloudflare:*', 'node:*'],
  // only the class of its own errors is needed from the backend's log
  alias: { pino: join(here, 'no-pino.ts') },
});
const script = bundle.outputFiles[0]!.text;

const recorded = new Map(
  (
    JSON.parse(
      readFileSync(join(here, '../../server/test/land/recordings/pad-us.json'), 'utf8'),
    ) as {
      url: string;
      form: string;
      response: unknown;
    }[]
  ).map(({ url, form, response }) => [`${url} ${form}`, JSON.stringify(response)]),
);
const standIn = new StandIn();

/** Everything the worker asks for ends here, in this process, whose CPU time is not counted. */
async function outside(request: Request): Promise<Response> {
  if (!request.url.startsWith('https://services.arcgis.com/')) return standIn.handle(request);
  const answer = recorded.get(`${request.url} ${await request.text()}`);
  return new Response(answer ?? null, { status: answer === undefined ? 404 : 200 });
}

/** CPU time of all threads of workerd in ms, from the scheduler, which counts nanoseconds. */
function cpuOf(pid: number): number {
  let sum = 0;
  for (const thread of readdirSync(`/proc/${pid}/task`)) {
    sum += Number(readFileSync(`/proc/${pid}/task/${thread}/schedstat`, 'utf8').split(' ')[0]);
  }
  return sum / 1e6;
}

function workerds(): number[] {
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .filter((pid) => {
      try {
        return readFileSync(`/proc/${pid}/comm`, 'utf8').trim() === 'workerd';
      } catch {
        return false;
      }
    })
    .map(Number);
}

class Runtime {
  readonly #dir = mkdtempSync(join(tmpdir(), 'cloudflare-fit-'));
  readonly #miniflare: Miniflare;
  readonly #others = workerds();
  #url = '';
  #pid = 0;

  constructor() {
    this.#miniflare = new Miniflare(
      convertV4MiniflareOptions({
        modules: [{ type: 'ESModule', path: 'worker.js', contents: script }],
        compatibilityDate: '2026-12-01',
        // the land adapter refuses redirects, which needs a flag
        compatibilityFlags: ['nodejs_compat', 'fetch_redirect_error'],
        durableObjects: { ACCOUNT: { className: 'Account', useSQLite: true } },
        d1Databases: ['DB'],
        resourcePersistencePath: this.#dir,
        telemetry: { enabled: false },
        outboundService: outside as never,
      }),
    );
  }

  async start(): Promise<this> {
    this.#url = (await this.#miniflare.ready).href;
    this.#pid = workerds().find((pid) => !this.#others.includes(pid)) ?? 0;
    return this;
  }

  async stop(): Promise<void> {
    await this.#miniflare.dispose();
    rmSync(this.#dir, { recursive: true, force: true });
  }

  async ask(path: string, body?: string | Uint8Array): Promise<{ text: string; ms: number }> {
    const before = cpuOf(this.#pid);
    const response = await fetch(
      this.#url + path,
      // miniflare would compress the answer, which on Cloudflare is not the Worker's work
      {
        headers: { 'accept-encoding': 'identity' },
        ...(body !== undefined && { method: 'POST', body: body as never }),
      },
    );
    const text = await response.text();
    // whatever the threads do after the last byte
    await new Promise((done) => setTimeout(done, 3));
    const ms = cpuOf(this.#pid) - before;
    if (response.status !== 200) throw new Error(`${path}: ${response.status} ${text}`);
    return { text, ms };
  }
}

const at = (share: number) => (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length * share)]!;
const median = at(0.5);

interface Work {
  readonly name: string;
  readonly path: (run: number) => string;
  readonly body?: () => string | Uint8Array | Promise<string>;
  /** What has to be there first. */
  readonly before?: (runtime: Runtime) => Promise<unknown>;
}

// A walk like a real one, and about the longest JSON that is accepted.
const typical = walk([PIECE]).pieces[0]!;
const long = (value: number) => Array.from({ length: PIECE }, (_, i) => value * (1 + i * 1e-13));
const longest: FixPiece = {
  ...typical,
  lat: long(-1.234567890123456e-101),
  lon: long(-1.234567890123456e-102),
  accuracy: long(1.234567890123456e-103),
  altitude: long(-1.234567890123456e-104),
  altitudeAccuracy: long(1.234567890123456e-105),
  speed: long(1.234567890123456e-106),
  speedAccuracy: long(1.234567890123456e-107),
};
const part = (piece: FixPiece, length: number) =>
  Object.fromEntries(Object.entries(piece).map(([field, list]) => [field, list.slice(0, length)]));
const pack = (piece: FixPiece) =>
  new Uint8Array(
    new Float64Array(
      Object.values(piece).flatMap((list) => list.map((v: number | null) => v ?? NaN)),
    ).buffer,
  );
/** The first bytes of all numbers, then the second ones, as worker.ts expects it. */
const regrouped = (bytes: Uint8Array) =>
  bytes.map((_, i) => bytes[(i % (bytes.length / 8)) * 8 + Math.floor(i / (bytes.length / 8))]!);
/** What the app could send instead of plain JSON. */
const SENT: Record<string, (piece: FixPiece) => Uint8Array> = {
  gzip: (piece) => gzipSync(JSON.stringify(piece)),
  deflated: (piece) => deflateRawSync(regrouped(pack(piece))),
};
const text = JSON.stringify(typical);
const longText = JSON.stringify(longest);
const latest = Date.UTC(10_000, 0) - 1;
const recording = (length: number) => ({
  startedAt: latest,
  endedAt: latest,
  segments: Array.from({ length }, (_, i) => ({
    cause: i === 0 ? 'START' : 'RESTART',
    startedAt: latest - i,
    endedAt: latest - i,
    fixes: 200,
  })),
});
const segments = JSON.stringify(recording(5000));
const kb = (body: string) => `${Math.round(body.length / 1000)} KB`;

/** A callback that the stand-in accepts once. */
async function attempt(provider: 'google' | 'github'): Promise<string> {
  const redirectUri = `https://api.example.org/auth/callback/${provider}`;
  const secrets = { state: 's'.repeat(43), nonce: 'n'.repeat(43), verifier: 'v'.repeat(43) };
  const address = await createProvider(provider, CLIENTS[provider], redirectUri).authorizationUrl(
    secrets,
  );
  const back = new URL((await standIn.handle(new Request(address))).headers.get('location')!);
  return JSON.stringify({
    attempt: secrets,
    params: Object.fromEntries(back.searchParams),
    redirectUri,
  });
}

const store = (name: string, form: string, body: string | Uint8Array, how = 'store'): Work => ({
  name: `store ${name}`,
  path: (run) => `object/${how}/${form}/${run}`,
  body: () => body,
});
const works: Work[] = [
  { name: 'nothing', path: () => 'discard' },
  { name: `receive ${kb(longText)}`, path: () => 'discard', body: () => longText },
  { name: 'pass it on to an object, unread', path: () => 'object/discard', body: () => longText },
  { name: 'parse it', path: () => 'parse', body: () => longText },
  { name: 'parse and validate it', path: () => 'validate', body: () => longText },
  ...FORMS.map((form) => store(`longest piece (${kb(longText)}) as ${form}`, form, longText)),
  ...FORMS.map((form) => store(`typical piece (${kb(text)}) as ${form}`, form, text)),
  ...[500, 250].map((n) =>
    store(`${n} fixes, longest, as text`, 'text', JSON.stringify(part(longest, n))),
  ),
  store('longest piece, gzipped by the app', 'gzip', SENT.gzip!(longest), 'store-sent'),
  store('typical piece, gzipped by the app', 'gzip', SENT.gzip!(typical), 'store-sent'),
  store('a piece sent as 64 KB of doubles', 'packed', pack(typical), 'store-binary'),
  store('the same, deflated by the app', 'deflated', SENT.deflated!(typical), 'store-sent'),
  store('longest piece, one row per fix', '-', longText, 'fixes'),
  ...['text', 'deflated'].map((form): Work => ({
    name: `store longest piece as ${form} in D1`,
    path: (run) => `d1/store/${form}/${run}`,
    body: () => longText,
  })),
  {
    name: `begin, 5000 segments (${kb(segments)})`,
    path: () => 'object/begin',
    body: () => segments,
  },
  {
    name: 'begin, 1000 segments',
    path: () => 'object/begin',
    body: () => JSON.stringify(recording(1000)),
  },
  {
    name: 'begin again, 5000 segments, compared',
    path: () => 'object/begin-again',
    body: () => segments,
    before: (runtime) => runtime.ask('object/begin', segments),
  },
  {
    name: 'download 5000 segments',
    path: () => 'object/recording',
    before: (runtime) => runtime.ask('object/begin', segments),
  },
  ...FORMS.map((form): Work => ({
    name: `download longest piece from ${form}`,
    path: () => `object/piece/${form}/0`,
    before: (runtime) => runtime.ask(`object/store/${form}/0`, longText),
  })),
  {
    name: 'download longest piece as the app gzipped it',
    path: () => 'object/piece/sent/0',
    before: (runtime) => runtime.ask('object/store-sent/gzip/0', SENT.gzip!(longest)),
  },
  {
    name: 'download longest piece from text in D1',
    path: () => 'd1/piece/text/0',
    before: (runtime) => runtime.ask('d1/store/text/0', longText),
  },
  {
    name: 'sign-in callback, Google',
    path: () => 'callback/google',
    body: () => attempt('google'),
  },
  {
    name: 'sign-in callback, GitHub',
    path: () => 'callback/github',
    body: () => attempt('github'),
  },
  {
    name: 'land lookup, PAD-US (later: from the cache)',
    path: () => 'land',
    body: () => JSON.stringify(LANDMARKS.arches),
  },
  { name: 'session of a request, D1', path: () => 'd1/session' },
];

const loads = () =>
  loadavg()
    .map((load) => load.toFixed(1))
    .join(' ');
const only = process.env.ONLY;
console.log(`${cpus()[0]?.model}, load ${loads()}, script ${kb(script)}\n`);
console.log(
  `CPU time in ms. First: first such request to a new process, median and largest of ${PROCESSES}. ` +
    `Later: median and 90th percentile of ${WARM} after ${WARM_UP}.\n`,
);
console.log('| | First | Largest | Later | 90 % |\n|---|---|---|---|---|');
for (const work of works.filter(({ name }) => !only || name.includes(only))) {
  const first: number[] = [];
  const later: number[] = [];
  for (let p = 0; p < PROCESSES; p += 1) {
    const runtime = await new Runtime().start();
    try {
      // the ways through miniflare, to the object and to D1 are not the work
      for (let i = 0; i < 5; i += 1) {
        await runtime.ask('discard', 'x');
        await runtime.ask('object/discard', 'x');
        await runtime.ask('d1/session');
      }
      await work.before?.(runtime);
      const ask = async (run: number) =>
        (await runtime.ask(work.path(run), await work.body?.())).ms;
      first.push(await ask(0));
      if (p > 0) continue;
      for (let i = 1; i <= WARM_UP; i += 1) await ask(i);
      for (let i = 1; i <= WARM; i += 1) later.push(await ask(WARM_UP + i));
    } finally {
      await runtime.stop();
    }
  }
  const cells = [median(first), Math.max(...first), median(later), at(0.9)(later)];
  console.log(`| ${work.name} | ${cells.map((ms) => ms.toFixed(1)).join(' | ')} |`);
}
console.log(`\nload at the end ${loads()}`);

if (!only) {
  // As in ADR-1043: 8 walks of 12 hours, with all digits and with positions rounded to 1e-7 degrees.
  const WALKS = 8;
  const FIXES = 12 * 3600;
  const round = (list: readonly number[]) => list.map((v) => Math.round(v * 1e7) / 1e7);
  const pieces = Array.from({ length: WALKS }, (_, seed) => walk([FIXES], seed).pieces).flat();
  console.log(`\nStorage of ${WALKS} walks of 12 hours.\n`);
  console.log('| | Bytes per fix | Rounded | Rows written for 12 hours |\n|---|---|---|---|');
  for (const [place, form] of [
    ['object', 'row per fix'],
    ...FORMS.map((name) => ['object', name]),
    ...Object.keys(SENT).map((name) => ['object', `${name} by the app`]),
    ...FORMS.map((name) => ['d1', name]),
  ] as [string, string][]) {
    const sizes: number[] = [];
    let written = 0;
    for (const rounded of [false, true]) {
      const runtime = await new Runtime().start();
      let bytes = 0;
      written = 0;
      for (const [key, piece] of pieces.entries()) {
        const sent = rounded ? { ...piece, lat: round(piece.lat), lon: round(piece.lon) } : piece;
        const [name = '', byApp] = form.split(' by the app');
        const how =
          form === 'row per fix' ? 'fixes/-' : `store${byApp === undefined ? '' : '-sent'}/${name}`;
        const body = byApp === undefined ? JSON.stringify(sent) : SENT[name]!(sent);
        const { text } = await runtime.ask(`${place}/${how}/${key}`, body);
        const answer = JSON.parse(text);
        written += answer.written;
        bytes = answer.bytes;
      }
      sizes.push(bytes / WALKS / FIXES);
      await runtime.stop();
    }
    const cells = [...sizes.map((size) => size.toFixed(0)), written / WALKS];
    console.log(`| ${place}, ${form} | ${cells.join(' | ')} |`);
  }
}
process.exit(0);
