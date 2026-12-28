import geodesic from 'geographiclib-geodesic';
import { describe, expect, test } from 'vitest';
import {
  cleanUp,
  DividedRoute,
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  type LatLon,
  type Run,
  type SegmentedFix,
  TravelFinder,
} from '../src/index.ts';
import { CASES, everySecond, type Leg, makeTrial, random } from './flaky.ts';
import { MPH, travel, unmeasured } from './rides.ts';
import { destination, fix, START_TIME } from './track.ts';

// The expected values come from how the walks are made: lengths by GeographicLib, and the numbers
// of the table in #153, which follow from the equations of constant acceleration (ADR-1153).

const WALK = 1.4;
/** On a straight walk. */
const at = (seconds: number, speed = WALK): SegmentedFix => ({
  ...fix(seconds, seconds * speed),
  segment: 1,
});
const walk = (count: number, step = 1, speed = WALK) =>
  Array.from({ length: count }, (_, i) => at(i * step, speed));
/** The walk leads to 60 degrees, so this is to its right. */
const aside = (one: SegmentedFix, metres: number, bearing = 150): SegmentedFix => ({
  ...one,
  ...destination(one, bearing, metres),
});
const apart = (a: LatLon | undefined, b: LatLon | undefined) => {
  if (!a || !b) throw new Error('no such fix');
  return geodesic.Geodesic.WGS84.Inverse(a.lat, a.lon, b.lat, b.lon).s12 ?? NaN;
};
const along = (fixes: readonly LatLon[]) =>
  fixes.slice(1).reduce((sum, to, i) => sum + apart(fixes[i], to), 0);

function found(fixes: readonly SegmentedFix[]) {
  const route = new JudgedRoute();
  const [final, open] = [route.add(fixes), route.provisional()];
  const track = extendTrack(EMPTY_TRACK, [...final.points, ...open.points], Infinity);
  return cleanUp([...final.runs, ...open.runs], track);
}

test.each([
  [1, 127.2],
  [5, 25.4],
  [10, 12.7],
])('700 mph from a walk of 2.5 mph, in %s s', (seconds, gravities) => {
  const pace = 2.5 * MPH;
  const fixes = walk(400 / seconds, seconds, pace);
  const i = 200 / seconds;
  // Straight ahead, so that the way back is the shorter one.
  fixes[i] = { ...at(i * seconds), ...destination(fixes[i - 1] ?? at(0), 60, 700 * MPH * seconds) };
  const { worst } = found(fixes) ?? {};
  expect(worst?.seconds).toBe(seconds);
  expect(worst?.metres).toBeCloseTo(700 * MPH * seconds, 1);
  expect((worst?.speed ?? NaN) / MPH).toBeCloseTo(700, 1);
  expect((worst?.gentlest?.peak ?? NaN) / MPH).toBeCloseTo(1397.5, 1);
  expect(worst?.gentlest?.gravities).toBeCloseTo(gravities, 1);
});

describe('what was taken out', () => {
  test('a single jump: both ways are legs, and the walk goes on', () => {
    const fixes = walk(600);
    fixes[300] = aside(at(300), 500);
    const result = found(fixes);
    expect(result?.points).toBe(1);
    const real = apart(fixes[299], fixes[301]);
    expect(result?.distance).toBeCloseTo(along(fixes.slice(299, 302)) - real, 2);
    expect(result?.worst).toMatchObject({ since: START_TIME + 299_000, lasting: 2000, seconds: 1 });
    expect(result?.worst.before).toBeCloseTo(WALK, 2);
    expect(result?.worst.after).toBeCloseTo(WALK, 2);
  });

  test('a group: its slow points count, and the fastest leg is the way out or back', () => {
    const fixes = walk(600);
    for (let i = 300; i < 310; i++) fixes[i] = aside(at(i), 500);
    const result = found(fixes);
    expect(result?.points).toBe(10);
    const real = apart(fixes[299], fixes[310]);
    expect(result?.distance).toBeCloseTo(along(fixes.slice(299, 311)) - real, 2);
    expect(result?.worst.speed).toBeCloseTo(500, 1);
    expect(result?.worst.lasting).toBe(11_000);
  });

  test('several runs: the worst one, and the sums of all', () => {
    const fixes = walk(900);
    fixes[200] = aside(at(200), 300);
    fixes[500] = aside(at(500), 900);
    fixes[501] = aside(at(501), 900);
    const result = found(fixes);
    expect(result?.points).toBe(3);
    expect(result?.worst.since).toBe(START_TIME + 499_000);
    expect(result?.worst.speed).toBeCloseTo(900, 1);
    const removed = [
      [199, 201],
      [499, 502],
    ].reduce(
      (sum, [from = 0, to = 0]) =>
        sum + along(fixes.slice(from, to + 1)) - apart(fixes[from], fixes[to]),
      0,
    );
    expect(result?.distance).toBeCloseTo(removed, 2);
  });

  test('a bad start has no pace before it, and a bad end none after it', () => {
    const start = walk(600).map((one, i) => (i < 5 ? aside(one, 800) : one));
    const first = found(start);
    expect(first?.points).toBe(5);
    expect(first?.distance).toBeCloseTo(along(start.slice(0, 6)), 2);
    expect(first?.worst.before).toBeUndefined();
    expect(first?.worst.after).toBeCloseTo(WALK, 1);
    expect(first?.worst.gentlest?.peak).toBeCloseTo(2 * 800 - WALK, 0);

    const end = walk(600).map((one, i) => (i >= 595 ? aside(one, 800) : one));
    const last = found(end);
    expect(last?.points).toBe(5);
    expect(last?.distance).toBeCloseTo(along(end.slice(594)), 2);
    expect(last?.worst.before).toBeCloseTo(WALK, 1);
    expect(last?.worst.after).toBeUndefined();
  });

  test.each([
    ['a gap', (one: SegmentedFix) => ({ ...one, time: one.time + 20_000 })],
    ['a pause', (one: SegmentedFix) => ({ ...one, segment: 2 })],
  ])('nothing is counted across %s', (_, later) => {
    // The first one after it is wrong, so only its way back is a leg.
    const fixes = walk(600).map((one, i) => (i < 300 ? one : later(one)));
    fixes[300] = aside(fixes[300] as SegmentedFix, 500);
    const result = found(fixes);
    expect(result?.points).toBe(1);
    expect(result?.distance).toBeCloseTo(apart(fixes[300], fixes[301]), 2);
    expect(result?.worst.before).toBeUndefined();
    expect(result?.worst.since).toBe(fixes[300]?.time);
  });
});

describe('times that lie close together', () => {
  test('an ordinary error within a tenth of a second is nothing notable', () => {
    // 10 m in 0.1 s would be 224 mph.
    const fixes = walk(600);
    fixes.splice(300, 0, { ...aside(at(299), 10), time: START_TIME + 299_100 });
    expect(found(fixes)).toBeUndefined();
  });

  test('only a leg of half a second or more has a speed', () => {
    const fixes = walk(600);
    fixes.splice(300, 0, { ...aside(at(299), 450), time: START_TIME + 299_100 });
    const { worst } = found(fixes) ?? {};
    // The way back, in the other 0.9 s.
    expect(worst?.seconds).toBeCloseTo(0.9, 6);
    expect(worst?.speed).toBeCloseTo(apart(fixes[300], fixes[301]) / 0.9, 1);
  });

  test.each([0, -5000])('a time %s ms after the last one gives no number', (off) => {
    const fixes = walk(600);
    fixes[300] = { ...aside(at(300), 500), time: START_TIME + 299_000 + off };
    const result = found(fixes);
    const { speed = 0, gentlest } = result?.worst ?? {};
    expect(Number.isFinite(speed)).toBe(true);
    expect(Number.isFinite(gentlest?.gravities ?? 0)).toBe(true);
    expect(speed).toBeLessThanOrEqual(501);
  });
});

test.each([
  'clean walk',
  'clean run',
  'clean switchbacks',
  'sprint of 15 s',
  'tunnel of 2 min',
  'slide at 3 to 5 m/s',
  'slow slide',
  'drift at rest',
  'altitude spikes',
  'shifted times',
])('nothing notable: %s', (name) => {
  const one = CASES.find((some) => some.name === name);
  if (!one) throw new Error('no such case');
  for (const seed of [1, 2, 3]) {
    expect(found(makeTrial(one, seed, everySecond).fixes)).toBeUndefined();
  }
});

describe('a ride is not an error of the receiver', () => {
  const hike = (minutes: number): Leg => ({ seconds: minutes * 60, speed: WALK });
  const drive = (minutes: number): Leg => ({ seconds: minutes * 60, speed: 65 * MPH });

  test('too short to be known, by the speed that was measured', () => {
    const { fixes } = travel({ legs: [hike(10), drive(1.5), hike(10)] });
    const finder = new TravelFinder();
    finder.add(fixes);
    expect(finder.travel().fast).toEqual([]);
    expect(found(fixes)).toBeUndefined();
  });

  test('without measured speeds, by how long it lasts', () => {
    const { fixes } = travel({ legs: [hike(10), drive(4), hike(10)] }, { meter: unmeasured });
    expect(found(fixes)).toBeUndefined();
  });

  test('a known one, also at its edges, but not what was wrong on foot', () => {
    const { fixes } = travel({ legs: [hike(15), drive(5), hike(15)] });
    const cleaned = (some: readonly SegmentedFix[]) => {
      const finder = new TravelFinder();
      finder.add(some);
      const route = new DividedRoute(finder.travel().fast);
      const [final, open] = [route.add(some), route.provisional()];
      const track = extendTrack(EMPTY_TRACK, [...final.points, ...open.points], Infinity);
      const times = route.parts
        .filter(({ onFoot }) => onFoot)
        .map(({ from, to }) => [from, to] as const);
      expect(times).toHaveLength(2);
      return cleanUp([...final.runs, ...open.runs], track, times);
    };
    expect(cleaned(fixes)).toBeUndefined();
    const jump = (i: number) => fixes.map((one, j) => (i === j ? aside(one, 500) : one));
    expect(cleaned(jump(400))?.points).toBe(1);
    // Half a minute before the drive nobody knows which it is.
    expect(cleaned(jump(870))).toBeUndefined();
  });
});

test.each([
  'single jumps',
  'groups of 11 to 30',
  'several leaps',
  'bad start',
  'slide, then catching up',
])('fed in pieces is the same as all at once: %s', (name) => {
  const one = CASES.find((some) => some.name === name);
  if (!one) throw new Error('no such case');
  const next = random(5);
  const { fixes } = makeTrial(one, 4, everySecond);
  const whole = new JudgedRoute();
  const expected = [...whole.add(fixes).runs, ...whole.provisional().runs];
  expect(expected.length).toBeGreaterThan(0);
  const route = new JudgedRoute();
  const runs: Run[] = [];
  for (let from = 0; from < fixes.length;) {
    const to = from + 1 + Math.floor(next() * 300);
    runs.push(...route.add(fixes.slice(from, to)).runs);
    route.provisional();
    from = to;
  }
  expect([...runs, ...route.provisional().runs]).toEqual(expected);
});
