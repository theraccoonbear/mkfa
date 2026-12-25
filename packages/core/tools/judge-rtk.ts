/**
 * Judges and smooths the fixes of two phones carried along a reference trajectory
 * (ADR-1074, ADR-1099):
 *
 *   MKFA_DEV_NET=1 scripts/dev.sh node packages/core/tools/judge-rtk.ts
 *
 * The data are "Smartphone GNSS and Sensor Data with RTK Reference Trajectory",
 * TU Wien, https://researchdata.tuwien.ac.at/records/y6gxm-6mg51, CC BY 4.0. The
 * download has 650 MB and stays in build/.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import {
  applyJudgements,
  distance,
  type LatLon,
  type SegmentedFix,
  smoothedRoute,
} from '../src/index.ts';
import { forward, hindsight, judged, length, type Method, untouched } from '../test/flaky.ts';

const CACHE = new URL('../../../build/rtk/', import.meta.url);
const SOURCE =
  'https://researchdata.tuwien.ac.at/api/records/y6gxm-6mg51/files/collected_data.zip/content';
const SHA256 = 'ade51c274e79bfd6c63ed3edfe5bd616efc23bfae6a8d69f7975cf0344a2c2a5';
/** Recorded inside a car, as their descriptions say. */
const IN_A_CAR = new Set(['22', '40']);

async function download(): Promise<Buffer> {
  const file = new URL('collected_data.zip', CACHE);
  const matches = (data: Buffer) => createHash('sha256').update(data).digest('hex') === SHA256;
  const cached = await readFile(file).catch(() => undefined);
  if (cached && matches(cached)) return cached;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(SOURCE, { signal: AbortSignal.timeout(840_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      if (!matches(data)) throw new Error('wrong checksum');
      await mkdir(CACHE, { recursive: true });
      await writeFile(new URL('partial', CACHE), data);
      await rename(new URL('partial', CACHE), file);
      return data;
    } catch (error) {
      if (attempt === 5) throw error;
      console.error(`${String(error)}; trying again`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
    }
  }
}

/** The files of a ZIP archive, from its central directory. */
function entries(zip: Buffer): Map<string, () => string> {
  const files = new Map<string, () => string>();
  const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const packed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const stored = zip.readUInt16LE(at + 10) === 0;
    files.set(zip.toString('utf8', at + 46, at + 46 + nameLength), () => {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + packed);
      return (stored ? data : inflateRawSync(data)).toString('utf8');
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

interface Reference extends LatLon {
  readonly time: number;
}

/** From geocentric coordinates, by iteration. */
function fromXyz(x: number, y: number, z: number): LatLon {
  const e2 = 0.00669437999014;
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 6; i++) {
    const n = 6378137 / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + e2 * n * Math.sin(lat), p);
  }
  return { lat: (lat * 180) / Math.PI, lon: (Math.atan2(y, x) * 180) / Math.PI };
}

function readReference(text: string): Reference[] {
  const [head = '', ...rows] = text.split(/\r?\n/);
  const names = head.split('\t');
  const column = (name: string) => names.indexOf(name);
  const [role, x, y, z, when] = ['Point Role', 'WGS84 X', 'WGS84 Y', 'WGS84 Z', 'Date/Time'].map(
    column,
  ) as [number, number, number, number, number];
  return rows.flatMap((row) => {
    const cells = row.split('\t');
    const at = /^(\d+)\.(\d+)\.(\d+) (\d+):(\d+):(\d+)$/.exec(cells[when] ?? '');
    // Only positions from the carrier phase are good to centimetres.
    if (!at || !cells[role]?.includes('PhaseMeasuredRTK')) return [];
    const [day, month, year, hour, minute, second] = at.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    // The times are CET.
    const time = Date.UTC(year, month - 1, day, hour - 1, minute, second);
    return [{ time, ...fromXyz(Number(cells[x]), Number(cells[y]), Number(cells[z])) }];
  });
}

/** What the platform's GPS provider gave, which is what the recorder stores (ADR-1005). */
function readFixes(log: string): SegmentedFix[] {
  return log.split('\n').flatMap((line) => {
    if (!line.startsWith('Fix,GPS,')) return [];
    const cells = line.split(',');
    const [lat, lon, altitude, , accuracy, , time] = cells.slice(2).map(Number) as number[];
    return [
      {
        time: time as number,
        lat: lat as number,
        lon: lon as number,
        altitude: altitude as number,
        accuracy: accuracy as number,
        segment: 1,
      },
    ];
  });
}

function referenceAt(reference: readonly Reference[], time: number): LatLon | undefined {
  const next = reference.findIndex((point) => point.time >= time);
  const [a, b] = [reference[next - 1], reference[next]];
  if (!a || !b || b.time - a.time > 3000) return undefined;
  const share = (time - a.time) / (b.time - a.time);
  return { lat: a.lat + (b.lat - a.lat) * share, lon: a.lon + (b.lon - a.lon) * share };
}

const METHODS: readonly (readonly [string, Method, typeof applyJudgements])[] = [
  ['raw', untouched, applyJudgements],
  ['forward', forward, applyJudgements],
  ['hindsight', hindsight, applyJudgements],
  ['judged', judged, applyJudgements],
  ['judged, smoothed', judged, smoothedRoute],
];

const files = entries(await download());
const errors = METHODS.map((): number[] => []);
const lengths = METHODS.map(() => 0);
const offs = METHODS.map((): number[] => []);
const touched = METHODS.map(() => ({ rest: 0, moved: 0, leftOut: 0 }));
let [walks, fixCount, trueLength, coverage, smoothReference] = [0, 0, 0, 0, 0];
for (const [name, read] of files) {
  const set = /dataset_(\d+)_trajectory\.txt$/.exec(name)?.[1];
  if (set === undefined || IN_A_CAR.has(set)) continue;
  const reference = readReference(read());
  const folder = name.slice(0, name.indexOf('rover_trajectory_data/'));
  for (const [log, readLog] of files) {
    if (!log.startsWith(`${folder}Pixel`) || !/gnss_log[^/]*\.txt$/.test(log)) continue;
    // Only the longest part in which every fix has a reference, so that both cover the same.
    const all = readFixes(readLog()).map((fix) => ({
      fix,
      real: referenceAt(reference, fix.time),
    }));
    let best: { fix: SegmentedFix; real: LatLon }[] = [];
    let run: typeof best = [];
    for (const { fix, real } of all) {
      if (real) run.push({ fix, real });
      if (!real || fix === all.at(-1)?.fix) {
        if (run.length > best.length) best = run;
        run = [];
      }
    }
    if (best.length < 60) continue;
    const real = best.reduce(
      (sum, { real: to }, i) =>
        sum + (i > 0 ? distance((best[i - 1] as (typeof best)[0]).real, to) : 0),
      0,
    );
    // The static ones have no distance to compare.
    if (real < 100) continue;
    walks++;
    coverage += best.length / all.length;
    fixCount += best.length;
    trueLength += real;
    const fixes = best.map(({ fix }) => fix);
    // How much of the reference itself the smoothing takes for wobble.
    const exact = best.map(({ fix, real: at }) => ({ ...fix, ...at }));
    smoothReference += length(smoothedRoute(exact, untouched(exact)));
    for (const [m, [, method, routeOf]] of METHODS.entries()) {
      const judgements = method(fixes);
      const route = routeOf(fixes, judgements);
      const metres = length(route);
      lengths[m] = (lengths[m] as number) + metres;
      offs[m]?.push(Math.abs(metres / real - 1));
      const count = touched[m] as (typeof touched)[number];
      let used = 0;
      for (const [i, { verdict, reason }] of judgements.entries()) {
        if (verdict === 'leftOut') count.leftOut++;
        else {
          const point = route[used++] as (typeof route)[number];
          errors[m]?.push(distance(point, (best[i] as (typeof best)[0]).real));
          if (reason === 'rest') count.rest++;
          else if (verdict === 'moved') count.moved++;
        }
      }
    }
  }
}
console.log(
  `${walks} walks, ${fixCount} fixes, ${(trueLength / 1000).toFixed(2)} km by the reference, ${((coverage / walks) * 100).toFixed(0)}% of the fixes used`,
);
console.log(
  '| Method | Error rms, m | 95% | Largest | Distance, all | Distance off, mean | Left out | Moved | Moved to a rest |',
);
console.log('|---|---|---|---|---|---|---|---|---|');
for (const [m, [name]] of METHODS.entries()) {
  const sorted = (errors[m] as number[]).sort((a, b) => a - b);
  const rms = Math.sqrt(sorted.reduce((sum, e) => sum + e * e, 0) / sorted.length);
  const { rest, moved, leftOut } = touched[m] as (typeof touched)[number];
  const off = (offs[m] as number[]).reduce((sum, o) => sum + o, 0) / walks;
  console.log(
    `| ${name} | ${rms.toFixed(2)} | ${sorted[Math.floor(sorted.length * 0.95)]?.toFixed(1)} | ${sorted.at(-1)?.toFixed(1)} | ${(((lengths[m] as number) / trueLength - 1) * 100).toFixed(1)}% | ${(off * 100).toFixed(1)}% | ${leftOut} | ${moved} | ${rest} |`,
  );
}
console.log(
  `\nThe reference itself, smoothed as the fixes are: ${((smoothReference / trueLength - 1) * 100).toFixed(1)}%`,
);
