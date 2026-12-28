import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';
import {
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  JUDGEMENT_SETTINGS,
  judgeFixes,
  MAX_GAP_MS,
  type JudgedPart,
  type SegmentedFix,
  type SegmentedPoint,
  smoothedRoute,
} from '../src/index.ts';
import { CASES, everySecond, makeTrial, random, sliding, uneven } from './flaky.ts';
import { fix } from './track.ts';

const WALK = 1.4;
const at = (seconds: number, metres = seconds * WALK): SegmentedFix => ({
  ...fix(seconds, metres),
  segment: 1,
});
const walk = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => at(from + i));
/** 2 km aside, where nobody gets in a second. */
const wrong = (one: SegmentedFix) => ({ ...one, lat: one.lat + 0.02 });
/** Everything at once. */
function routeOf(fixes: readonly SegmentedFix[], maxGap?: number): JudgedPart {
  const route = new JudgedRoute(maxGap);
  const [final, open] = [route.add(fixes), route.provisional()];
  return {
    points: [...final.points, ...open.points],
    leftOut: [...final.leftOut, ...open.leftOut],
    moved: [...final.moved, ...open.moved],
    runs: [...final.runs, ...open.runs],
  };
}
const trackOf = (points: readonly SegmentedPoint[]) => extendTrack(EMPTY_TRACK, points, Infinity);
const near = (actual: number, metres: number) =>
  expect(Math.abs(actual - metres)).toBeLessThanOrEqual(1);

describe('one page after the other gives the same as all at once', () => {
  test.each(CASES.map((one) => [one.name, one] as const))('%s', (_, one) => {
    const next = random(11);
    for (const rate of [everySecond, uneven]) {
      const { fixes } = makeTrial(one, 4, rate);
      const route = new JudgedRoute();
      const points: SegmentedPoint[] = [];
      for (let from = 0; from < fixes.length;) {
        const to = from + 1 + Math.floor(next() * 300);
        points.push(...route.add(fixes.slice(from, to)).points);
        // Asked in between, it must not disturb what follows.
        route.provisional();
        from = to;
      }
      points.push(...route.provisional().points);
      expect(points).toEqual(smoothedRoute(fixes, judgeFixes(fixes), MAX_GAP_MS));
    }
  });
});

describe('a gap', () => {
  test('of fixes that were left out is none: the receiver was running', () => {
    // 20 fixes at another place each, so that none of them can be moved or believed.
    const fixes = walk(0, 200).map((one, i) =>
      i >= 100 && i < 120 ? { ...one, lat: one.lat + 0.02 * (i - 98), lon: one.lon - 1 } : one,
    );
    const { points, leftOut, moved } = routeOf(fixes);
    expect(leftOut.length + moved.length).toBe(20);
    const { stretches, distance } = trackOf(points);
    expect(stretches).toHaveLength(1);
    near(distance, 199 * WALK);
  });

  test.each([
    [15, 1],
    [16, 2],
  ])('of %s s between received fixes gives %s stretches', (seconds, stretches) => {
    const fixes = [...walk(0, 100), ...walk(99 + seconds, 200)];
    expect(trackOf(routeOf(fixes).points).stretches).toHaveLength(stretches);
    expect(trackOf(routeOf(fixes, Infinity).points).stretches).toHaveLength(1);
  });

  test('is not hidden by a wrong fix at its edge', () => {
    const fixes = [...walk(0, 100), wrong(at(100)), ...walk(130, 230)];
    expect(trackOf(routeOf(fixes).points).stretches).toHaveLength(2);
  });

  test('is not made by a wrong time', () => {
    const fixes = walk(0, 200);
    fixes[100] = { ...at(100), time: at(5000).time };
    const { points, leftOut } = routeOf(fixes);
    expect(leftOut).toEqual([fixes[100]]);
    expect(trackOf(points).stretches).toHaveLength(1);
  });
});

test('says which fixes are not used as they are', () => {
  const fixes = walk(0, 200);
  fixes[50] = wrong(at(50));
  fixes[60] = { ...at(60), lat: NaN };
  const { points, leftOut, moved } = routeOf(fixes);
  expect(moved).toEqual([fixes[50]]);
  expect(leftOut).toEqual([fixes[60]]);
  expect(points).toHaveLength(199);
});

describe('no reliable route', () => {
  const unreliable = (fixes: readonly SegmentedFix[]) => {
    const route = new JudgedRoute();
    route.add(fixes);
    return route.provisional().unreliable;
  };
  test('comes out of slides from beginning to end', () => {
    expect(unreliable(sliding(1800).fixes)).toBe(true);
    // Nor out of two segments of them.
    const paused = sliding(1800).fixes.map((one, i) => (i < 900 ? one : { ...one, segment: 2 }));
    expect(unreliable(paused)).toBe(true);
  });

  test('is not said when most of it was a walk', () => {
    const { fixes, truth } = sliding(1800, 300);
    expect(unreliable(fixes)).toBe(false);
    // The walk after the slides is all there, on its own.
    const [first, last] = [fixes[300], fixes[1799]];
    const stretch = trackOf(routeOf(fixes).points).stretches.at(-1) ?? [];
    expect([stretch[0]?.time, stretch.at(-1)?.time]).toEqual([first?.time, last?.time]);
    const missed = truth.slice(300, 1800).filter(({ time }, i) => stretch[i]?.time !== time);
    expect(missed).toEqual([]);
    expect(Math.abs(trackOf(stretch).distance - 1499 * WALK)).toBeLessThan(0.02 * 1499 * WALK);
  });

  test.each([
    [290, true],
    [320, false],
  ])('is said when nowhere 5 minutes are a route: %s s before a drive, %s', (seconds, expected) => {
    // 20 m/s for 20 minutes.
    const drive = Array.from({ length: 1200 }, (_, i) => at(seconds + i, seconds * WALK + i * 20));
    expect(unreliable([...walk(0, seconds), ...drive])).toBe(expected);
  });

  test.each(CASES.map((one) => [one.name, one] as const))('is not said of: %s', (_, one) => {
    for (const rate of [everySecond, uneven])
      expect(unreliable(makeTrial(one, 4, rate).fixes)).toBe(false);
  });

  test.each<[string, SegmentedFix[]]>([
    ['no fixes', []],
    ['one fix', walk(0, 1)],
    ['equal times', walk(0, 300).map((one) => ({ ...one, time: at(0).time }))],
    ['invalid positions', walk(0, 300).map((one) => ({ ...one, lat: NaN }))],
    ['invalid times', walk(0, 300).map((one) => ({ ...one, time: NaN }))],
  ])('is not said of %s, which can be read', (_, fixes) => {
    const { points, leftOut, moved } = routeOf(fixes);
    expect(points.length + leftOut.length).toBe(fixes.length);
    expect(moved).toEqual([]);
    expect(unreliable(fixes)).toBe(false);
  });
});

test('a rest without any drift corrects nothing', () => {
  const still = Array.from({ length: 200 }, (_, i) => at(i, 0));
  expect(routeOf(still).moved).toEqual([]);
});

test('the settings are all numbers that the judgement has', async () => {
  const numbers: number[] = [];
  for (const file of ['judge.ts', 'chain.ts', 'smooth.ts', 'travel.ts']) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');
    for (const [, value = ''] of source.matchAll(/^(?:export )?const [A-Z_]+ = ([\d._]+);$/gm)) {
      numbers.push(Number(value.replaceAll('_', '')));
    }
  }
  expect(numbers.length).toBeGreaterThan(20);
  expect(JUDGEMENT_SETTINGS).toEqual(numbers);
});
