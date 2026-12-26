/**
 * Compares heights and climb from the recorded terrain tiles with USGS 3DEP, on made-up walks with
 * the wobble of a receiver, for the threshold of ADR-1110:
 *
 *   scripts/dev.sh node packages/core/tools/terrain-report.ts
 */
import { heightChange, judgeFixes } from '../src/index.ts';
import { readTerrainTile, terrainHeight, terrainTilesAt } from '../src/terrain/index.ts';
import type { LatLon } from '../src/index.ts';
import {
  along,
  GROUND_PATHS,
  recordedTiles,
  SPACING,
  surveyed,
  TILE_NAMES,
  tilePng,
  walkOn,
} from '../test/ground.ts';
import { receiveOn, smooth, WOBBLES } from '../test/wobble.ts';

const THRESHOLDS = [1, 2, 3, 4, 5, 7, 10];
const SEEDS = 20;

const tiles = recordedTiles();
const ground = (places: readonly LatLon[]) =>
  places.map((place) => terrainHeight(tiles, place) ?? NaN);
const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

console.log('Tiles less 3DEP, m: middle, and 50%, 95% and all within\n');
console.log('| Path | Middle | 50% | 95% | All |\n|---|---|---|---|---|');
const sorted = (values: number[]) => values.sort((a, b) => a - b);
const at = (values: readonly number[], share: number) =>
  (values[Math.floor(share * (values.length - 1))] ?? NaN).toFixed(1);
const rows = GROUND_PATHS.map((path) => {
  const survey = surveyed(path);
  const off = ground(along(path, SPACING)).map((height, i) => height - (survey[i] ?? NaN));
  return { name: path.name, off };
});
for (const { name, off } of [...rows, { name: 'all', off: rows.flatMap((row) => row.off) }]) {
  const amounts = sorted(off.map(Math.abs));
  const cells = [at(sorted(off), 0.5), ...[0.5, 0.95, 1].map((share) => at(amounts, share))];
  console.log(`| ${name} | ${cells.join(' | ')} |`);
}

console.log(
  `\nClimb by threshold, m: ${THRESHOLDS.join(' / ')}\n\n| Path | ${['3DEP', 'tiles', ...WOBBLES.slice(1).flatMap(({ name }) => [`tiles, ${name}`, `GPS, ${name}`])].join(' | ')} |`,
);
console.log(`|---|${'---|'.repeat(2 + 2 * (WOBBLES.length - 1))}`);
const climbs = (heights: readonly number[]) =>
  THRESHOLDS.map((threshold) => heightChange(heights, threshold)?.gain ?? NaN);
const cell = (all: readonly (readonly number[])[]) =>
  THRESHOLDS.map((_, i) => mean(all.map((one) => one[i] ?? NaN)).toFixed(0)).join(' / ');
for (const path of GROUND_PATHS) {
  const moments = walkOn(path);
  const cells = WOBBLES.slice(1).flatMap((wobble) => {
    const byGround: number[][] = [];
    const byGps: number[][] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { fixes } = receiveOn(moments, wobble, seed);
      const route = smooth(fixes, judgeFixes(fixes));
      byGround.push(climbs(ground(route)));
      byGps.push(climbs(route.map(({ altitude = NaN }) => altitude)));
    }
    return [cell(byGround), cell(byGps)];
  });
  const still = [climbs(surveyed(path)), climbs(ground(along(path, SPACING)))];
  console.log(`| ${path.name} | ${[...still.map((one) => cell([one])), ...cells].join(' | ')} |`);
}

const time = (run: () => void) => {
  const start = performance.now();
  run();
  return (performance.now() - start).toFixed(0);
};
const [name = ''] = TILE_NAMES;
const png = tilePng(name);
const reading = Array.from({ length: 6 }, () => time(() => readTerrainTile(png)));
const [path] = GROUND_PATHS;
const places = path ? along(path, 0.45).slice(0, 14_400) : [];
console.log(
  `\nReading a tile, ms, one time after the other: ${reading.join(', ')}. For ${places.length} places: names of the tiles ${time(() => terrainTilesAt(places))} ms, heights ${time(() => ground(places))} ms`,
);
