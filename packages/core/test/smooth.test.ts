import { describe, expect, test } from 'vitest';
import {
  distance,
  elevationChange,
  JudgedRoute,
  judgeFixes,
  type SegmentedFix,
  type SegmentedPoint,
  smoothedRoute,
} from '../src/index.ts';
import type { Trial } from './flaky.ts';
import { fix } from './track.ts';
import { lengthOf, makeWalk, notSmoothed, PATHS, smooth, TUNING, WOBBLES } from './wobble.ts';

const SEEDS = 10;
const pathOf = (name: string) => {
  const found = [...PATHS, ...TUNING].find((path) => path.name === name);
  if (!found) throw new Error(`no path ${name}`);
  return found;
};
/** Seeds that the numbers of smooth.ts were not chosen with. */
const walks = (name: string, wobble: string, every = 1): Trial[] => {
  const how = WOBBLES.find((one) => one.name === wobble);
  if (!how) throw new Error(`no wobble ${wobble}`);
  return Array.from({ length: wobble === 'none' ? 1 : SEEDS }, (_, i) =>
    makeWalk(pathOf(name), how, 201 + i, every),
  );
};
const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const bare = ({ time, lat, lon, segment }: SegmentedFix): SegmentedFix => ({
  ...{ time, lat, lon, segment },
});
const routes = (fixes: readonly SegmentedFix[]) => {
  const judgements = judgeFixes(fixes);
  return [notSmoothed(fixes, judgements), smooth(fixes, judgements)] as const;
};
const at = (seconds: number, metres: number, more: Partial<SegmentedFix> = {}): SegmentedFix => ({
  ...{ ...fix(seconds, metres), segment: 1 },
  ...more,
});
const walk = (from: number, to: number, more?: Partial<SegmentedFix>) =>
  Array.from({ length: to - from }, (_, i) => at(from + i, (from + i) * 1.4, more));
const route = (fixes: readonly SegmentedFix[]) => smoothedRoute(fixes, judgeFixes(fixes));

// Shares of the distance, each somewhat wider than what was measured (ADR-1099),
// so that they fail only when the method gets worse.
describe('a route without errors keeps its length', () => {
  test.each([
    ['straight walk', 0.0005],
    ['winding trail', 0.012],
    ['bends', 0.005],
    ['running bends', 0.01],
    ['walk and run', 0.002],
    ['street corners', 0.018],
    // Legs of 41 m and of 26 m.
    ['switchbacks', 0.06],
    ['short switchbacks', 0.08],
  ])('%s', (name, off) => {
    for (const { fixes, metres } of walks(name, 'none')) {
      for (const version of [fixes, fixes.map(bare)]) {
        const [, smoothed] = routes(version);
        expect(Math.abs(lengthOf(smoothed) / metres - 1)).toBeLessThan(off);
      }
    }
  });
});

describe('the distance of a route with wobble is nearer to the truth', () => {
  test.each([
    ['straight walk', 0.03, 0.06],
    ['winding trail', 0.03, 0.08],
    ['street corners', 0.02, 0.05],
    ['short switchbacks', 0.09, 0.12],
    ['walk with rests', 0.06, 0.14],
    ['level hour', 0.03, 0.06],
  ])('%s', (name, wobbly, rough) => {
    for (const [wobble, most] of [
      ['wobbly', wobbly],
      ['rough', rough],
    ] as const) {
      const all = walks(name, wobble);
      for (const version of [(one: SegmentedFix) => one, bare]) {
        const offs = all.map(({ fixes, metres }) =>
          routes(fixes.map(version)).map((points) => lengthOf(points) / metres - 1),
        );
        const [before, after] = [0, 1].map((i) => mean(offs.map((off) => off[i] as number)));
        expect(Math.abs(after as number)).toBeLessThan(most);
        expect(Math.abs(after as number)).toBeLessThan((before as number) / 2);
      }
    }
  });
});

test('climb that is only noise is at least halved, and hills stay', () => {
  const off = (name: string, wobble: string) => {
    const all = walks(name, wobble).map(({ fixes, climb }) =>
      routes(fixes).map((points) => (elevationChange(points)?.gain ?? NaN) - climb),
    );
    return [0, 1].map((i) => mean(all.map((one) => one[i] as number))) as [number, number];
  };
  const [before, after] = off('level hour', 'rough');
  expect(before).toBeGreaterThan(200);
  expect(after).toBeLessThan(before / 2);
  // 4 hills of 25 m.
  expect(Math.abs(off('hills of 25 m', 'none')[1])).toBeLessThan(10);
  expect(Math.abs(off('hills of 25 m', 'wobbly')[1])).toBeLessThan(10);
});

test('an inaccurate fix counts less', () => {
  const aside = (accuracy: number) =>
    walk(0, 200, { accuracy: 4 }).map((one, i) =>
      i === 100 ? { ...one, lat: one.lat + 2e-5, accuracy } : one,
    );
  const off = (fixes: readonly SegmentedFix[]) =>
    distance(route(fixes)[98] as SegmentedPoint, at(98, 98 * 1.4));
  expect(off(aside(4))).toBeGreaterThan(0.05);
  expect(off(aside(40))).toBeLessThan(0.005);
});

test('a rest stays at one place', () => {
  const { fixes, truth } = walks('walk with rests', 'wobbly')[0] as Trial;
  const [judged, smoothed] = routes(fixes);
  const judgements = judgeFixes(fixes);
  const resting = judgements.flatMap(({ reason }, i) => (reason === 'rest' ? [i] : []));
  expect(resting.length).toBeGreaterThan(200);
  expect(truth).toHaveLength(smoothed.length);
  for (const i of resting) {
    const [before, after] = [judged[i], smoothed[i]] as [SegmentedPoint, SegmentedPoint];
    expect([after.lat, after.lon]).toEqual([before.lat, before.lon]);
  }
});

test('nothing is smoothed across a pause', () => {
  const away = walk(100, 200, { segment: 2 }).map((one) => ({ ...one, lat: one.lat + 0.001 }));
  const points = route([...walk(0, 100), ...away]);
  const alone = [...route(walk(0, 100)), ...route(away).map((one) => ({ ...one, segment: 2 }))];
  expect(points).toEqual(alone);
});

test('fixes that are far apart in time stay as they are', () => {
  const { fixes } = walks('winding trail', 'rough', 30)[0] as Trial;
  const [judged, smoothed] = routes(fixes);
  expect(smoothed).toEqual(judged);
});

test('across the 180th meridian', () => {
  // 1.5 m a second at the equator, and a metre to and fro.
  const fixes = Array.from({ length: 200 }, (_, i) => {
    const lon = 179.9987 + i * 1.35e-5;
    const lat = i % 2 === 0 ? 1e-5 : 0;
    return { time: i * 1000, lat, lon: lon > 180 ? lon - 360 : lon, segment: 1 };
  });
  const smoothed = route(fixes);
  const metres = distance(fixes[0] as SegmentedFix, fixes.at(-1) as SegmentedFix);
  expect(Math.abs(lengthOf(smoothed) - metres)).toBeLessThan(3);
  expect(smoothed.every(({ lon }) => Math.abs(lon) <= 180)).toBe(true);
});

test('an altitude that is missing stays missing, and the others are used', () => {
  const fixes = walk(0, 200).map((one, i) =>
    i >= 90 && i < 110 ? one : { ...one, altitude: 300 + i * 0.1 },
  );
  const smoothed = route(fixes);
  for (const [i, { altitude }] of smoothed.entries()) {
    if (i >= 90 && i < 110) expect(altitude).toBeUndefined();
    else expect(altitude).toBeCloseTo(300 + i * 0.1, 6);
  }
});

test('the received fixes are not changed', () => {
  const { fixes } = walks('winding trail', 'wobbly')[0] as Trial;
  const copy = structuredClone(fixes);
  const judged = new JudgedRoute();
  judged.add(fixes.map((one) => Object.freeze(one)));
  judged.provisional();
  expect(fixes).toEqual(copy);
});
