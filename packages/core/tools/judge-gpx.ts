/**
 * Judges and smooths the fixes of a GPX file (ADR-1074, ADR-1099). Run it with scripts/judge-gpx.sh.
 * Numbers go to stderr, without a position, a date or a name; with --write the
 * corrected file goes to stdout.
 */
import { readFile } from 'node:fs/promises';
import {
  applyJudgements,
  distance,
  elevationChange,
  type GpxTrack,
  judgeFixes,
  MILE,
  readGpx,
  type SegmentedFix,
  smoothedRoute,
  writeGpx,
} from '../src/index.ts';

const MPH = MILE / 3600;
const [path, option] = process.argv.slice(2);
if (path === undefined) throw new Error('usage: judge-gpx.ts FILE [--write]');

/** Miles along the points, and the greatest speeds in mph: of a step, and over 10 s or more. */
function measure(points: readonly SegmentedFix[]): string {
  let [metres, step, span] = [0, 0, 0];
  let start = 0;
  for (const [i, to] of points.entries()) {
    const from = points[i - 1];
    if (from?.segment !== to.segment) {
      start = i;
      continue;
    }
    metres += distance(from, to);
    const speed = (a: SegmentedFix) => distance(a, to) / ((to.time - a.time) / 1000);
    if (to.time > from.time) step = Math.max(step, speed(from));
    while (start + 1 < i && to.time - (points[start + 1] as SegmentedFix).time >= 10_000) start++;
    const first = points[start] as SegmentedFix;
    if (to.time - first.time >= 10_000) span = Math.max(span, speed(first));
  }
  const climb = elevationChange(points);
  return [
    `${(metres / MILE).toFixed(2)} miles`,
    `greatest speed ${(step / MPH).toFixed(1)} mph between two fixes`,
    `${(span / MPH).toFixed(1)} mph over 10 s or more`,
    climb ? `climb ${climb.gain.toFixed(0)} m` : 'no elevations',
  ].join(', ');
}

const gpx = readGpx(await readFile(path, 'utf8'));
const tracks: GpxTrack[] = [];
for (const [number, track] of gpx.tracks.entries()) {
  // Elevations stand in for altitudes: only their differences count.
  const fixes = track.segments.flatMap((points, segment) =>
    points.flatMap(({ lat, lon, time, elevation }): SegmentedFix[] =>
      time === undefined
        ? []
        : [{ lat, lon, time, segment, ...(elevation !== undefined && { altitude: elevation }) }],
    ),
  );
  const judgements = judgeFixes(fixes);
  // Points of a file are connected however far apart they are, as in the app (ADR-1042).
  const route = smoothedRoute(fixes, judgements);
  const counts = new Map<string, number>();
  let [jumps, altitudes] = [0, 0];
  for (const { verdict, reason, jump, altitude } of judgements) {
    const key = reason ? `${verdict === 'moved' ? 'moved' : 'left out'} (${reason})` : 'kept';
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (jump) jumps++;
    if (altitude !== undefined && verdict !== 'leftOut') altitudes++;
  }
  console.error(`Track ${number + 1}: ${fixes.length} fixes with a time`);
  for (const [key, count] of [...counts].sort()) console.error(`  ${key}: ${count}`);
  console.error(`  not connected with the one before: ${jumps}`);
  console.error(`  elevation estimated or left out: ${altitudes}`);
  console.error(`  before: ${measure(fixes)}`);
  console.error(`  judged: ${measure(applyJudgements(fixes, judgements))}`);
  console.error(`  smoothed: ${measure(route)}`);
  tracks.push({
    ...(track.name !== undefined && { name: track.name }),
    segments: Array.from({ length: route.at(-1)?.segment ?? 0 }, (_, i) =>
      route
        .filter(({ segment }) => segment === i + 1)
        .map(({ lat, lon, time, altitude }) => ({
          lat,
          lon,
          time,
          ...(altitude !== undefined && { elevation: altitude }),
        })),
    ),
  });
}
if (option === '--write') process.stdout.write(writeGpx({ ...gpx, tracks }));
