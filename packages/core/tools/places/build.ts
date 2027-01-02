// Makes the files of places that come with the app (ADR-1208): `make places`. Needs the network, about
// 2 GB of memory and a few minutes. Everything that is fetched is pinned here. Overture removes
// a release after 60 days and OpenStreetMap US keeps the newest files only, so a later run needs new
// pins; the files made are committed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { rootCertificates } from 'node:tls';
import { setTimeout } from 'node:timers/promises';
import type { Outline, Position } from '../../src/land/outline.ts';
import type { KnownPlace } from '../../src/saved-places/place-data.ts';
import {
  isOutdoors,
  kindsOfOsm,
  kindsOfOverture,
  missingCategories,
  outdoorsOnly,
  type Tags,
} from './kinds.ts';
import { packPlaces, withoutRepeats } from './pack.ts';

const STATES = ['MN', 'WI'];
const OVERTURE_RELEASE = '2026-12-16.0';
/** The files of https://layercake.openstreetmap.us, by the ETag of their version. */
const LAYERCAKE = {
  pois: '"f67b0bdb31734e585c27919938e146fd-911"',
  parks: '"0fa338952c780627c17d8c71c75f210d-138"',
  highways: '"d63e5038d178cbcaa07cbfe551b94b9e-5569"',
};
/** Of the data in those files; hiking routes, which they lack, are asked for as of this moment. */
const OSM_DATE = '2026-12-30T00:00:00Z';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
/** Cartographic boundary file of the US Census Bureau, which is in the public domain. */
const OUTLINES = {
  url: 'https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_500k.zip',
  sha256: '3e81cbb6cf5f60d9b01ef3e730afa14d61ce5f784252a0b33a696135e71447bc',
};
const DUCKDB = {
  url: 'https://github.com/duckdb/duckdb/releases/download/v2.0.1/duckdb-cli-linux-amd64.tar.gz',
  sha256: 'b676268be4d39e4e41a904442c9796c9914e645cc085c7505f048f2c992b5eca',
};

const WORK = resolve('build/places');
const OUT = resolve('apps/mobile/assets/places');
const here = (name: string) => join(WORK, name);

/** Tries three times, with pauses, since each step depends on somebody else's server. */
async function retried<T>(what: string, attempt: () => Promise<T>): Promise<T> {
  for (const pause of [10_000, 60_000, 0]) {
    try {
      return await attempt();
    } catch (error) {
      if (!pause) throw error;
      console.error(`${what} failed and is tried again:`, error);
      await setTimeout(pause);
    }
  }
  throw new Error('not reached');
}

async function ask(url: string, init: RequestInit = {}, seconds = 300): Promise<Response> {
  const answer = await fetch(url, {
    ...init,
    headers: { ...init.headers, 'user-agent': 'mkfa-build' },
    signal: AbortSignal.timeout(seconds * 1000),
  });
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return answer;
}

async function download({ url, sha256 }: { url: string; sha256: string }, name: string) {
  const right = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex') === sha256;
  if (existsSync(here(name)) && right(readFileSync(here(name)))) return;
  const bytes = await retried(
    name,
    async () => new Uint8Array(await (await ask(url)).arrayBuffer()),
  );
  if (!right(bytes)) throw new Error(`${url} is not the pinned file`);
  writeFileSync(here(name), bytes);
}

function run(command: string, args: readonly string[], env: Record<string, string> = {}) {
  const { status, signal, error } = spawnSync(command, args, {
    cwd: WORK,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
    timeout: 40 * 60_000,
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`${command} ended with ${status ?? signal}`);
}

async function* lines(name: string): AsyncGenerator<unknown> {
  for await (const line of createInterface({ input: createReadStream(here(name)) }))
    if (line) yield JSON.parse(line) as unknown;
}
async function all<T>(name: string): Promise<T[]> {
  const found: T[] = [];
  for await (const line of lines(name)) found.push(line as T);
  return found;
}

mkdirSync(WORK, { recursive: true });
mkdirSync(OUT, { recursive: true });
for (const [layer, etag] of Object.entries(LAYERCAKE)) {
  const url = `https://data.openstreetmap.us/layercake/${layer}.parquet`;
  const now = (await retried(layer, () => ask(url, { method: 'HEAD' }))).headers.get('etag');
  if (now !== etag) throw new Error(`${url} has another version now: ${now}; renew all pins`);
}
await download(DUCKDB, 'duckdb.tar.gz');
await download(OUTLINES, 'states.zip');
run('tar', ['-xzf', 'duckdb.tar.gz']);
// The dev container has no certificates of its own, but those of Node.js
writeFileSync(here('certificates.pem'), rootCertificates.join('\n'));

const areas = STATES.map((state) => `area["ISO3166-2"="US-${state}"]->.${state};`);
const routes = STATES.map(
  (state) => `relation[type=route][route~"^(hiking|foot|walking)$"][name](area.${state});`,
);
const query = `[out:json][timeout:170][date:"${OSM_DATE}"];${areas.join('')}(${routes.join('')});out tags center;`;
interface Routes {
  readonly remark?: string;
  readonly elements: readonly { tags: { name: string }; center?: { lat: number; lon: number } }[];
}
const { remark, elements } = await retried('Overpass', async () => {
  const body = new URLSearchParams({ data: query });
  return (await (await ask(OVERPASS, { method: 'POST', body })).json()) as Routes;
});
// It answers 200 with a remark when it ran out of time or memory
if (remark || elements.length === 0) throw new Error(`Overpass: ${remark ?? 'no routes'}`);

await retried('DuckDB', async () => {
  for (const name of ['states', 'overture', 'osm']) rmSync(here(`${name}.ndjson`), { force: true });
  run(here('duckdb'), ['-bail', '-f', resolve('packages/core/tools/places/extract.sql')], {
    HOME: WORK,
    SSL_CERT_FILE: here('certificates.pem'),
    STATES: STATES.join(),
    STATES_FILE: here('states.zip'),
    OVERTURE_RELEASE,
  });
  return Promise.resolve();
});

type Shape =
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };
const outlines = (await all<{ g: Shape | string }>('states.ndjson')).map(({ g }): Outline => {
  const shape = typeof g === 'string' ? (JSON.parse(g) as Shape) : g;
  return shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates;
});
if (outlines.length !== STATES.length) throw new Error('an outline is missing');

interface Row {
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
}
const overture = await all<
  Row & { tp: string | null; bc: string | null; l0: string | null; os: string | null }
>('overture.ndjson');
const missing = missingCategories(overture);
if (missing.length > 0)
  throw new Error(`no place has these categories any more, see kinds.ts: ${missing.join(' ')}`);
const businesses = overture
  .filter(({ os }) => os !== 'permanently_closed')
  .map((row): KnownPlace => ({
    name: row.name,
    lat: row.lat,
    lon: row.lon,
    kinds: kindsOfOverture(row),
  }))
  .filter(({ kinds }) => kinds.length > 0 && !isOutdoors(kinds));
const outdoors = (await all<Row & { tags: Tags }>('osm.ndjson'))
  .map(({ name, lat, lon, tags }): KnownPlace => ({
    name,
    lat,
    lon,
    kinds: outdoorsOnly(kindsOfOsm(tags, name)),
  }))
  .filter(({ kinds }) => kinds.length > 0);
for (const { tags, center } of elements)
  if (center) outdoors.push({ name: tags.name, lat: center.lat, lon: center.lon, kinds: ['hike'] });

for (const [name, source, date, places] of [
  ['businesses', 'Overture Maps', OVERTURE_RELEASE, businesses],
  ['outdoors', 'OpenStreetMap', OSM_DATE.slice(0, 10), outdoors],
] as const) {
  const sorted = places.toSorted((a, b) => a.lat - b.lat || a.lon - b.lon);
  const kept = withoutRepeats(sorted);
  const file = packPlaces(kept, { source, date, outlines });
  writeFileSync(join(OUT, `${name}.places`), file);
  const kinds = new Map<string, number>();
  for (const kind of kept.flatMap((place) => place.kinds))
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  console.log(
    name,
    places.length,
    'places,',
    kept.length,
    'without repeats,',
    file.length,
    'bytes',
  );
  console.log(Object.fromEntries(kinds));
}
