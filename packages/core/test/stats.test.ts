import { describe, expect, test } from 'vitest';
import {
  EMPTY_TRACK,
  extendTrack,
  KILOMETRE,
  MILE,
  pace,
  routeStats,
  splits,
  trackSplits,
  trackStats,
  type Point,
} from '../src/index.ts';
import { destination, fix, track } from './track.ts';

const near = (actual: number | undefined, expected: number, tolerance: number) => {
  expect(Math.abs((actual ?? NaN) - expected)).toBeLessThanOrEqual(tolerance);
};
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
// The relative error distance() is held to against GeographicLib, and its 1 mm per segment.
const metresOff = (metres: number, segments: number) => metres * 1e-6 + segments * 0.001;

describe('elapsed and moving time', () => {
  test('a steady walk is all moving', () => {
    const stats = routeStats(track({ seconds: 1000, speed: 1.4 }));
    expect(stats.elapsedTime).toBe(1000);
    expect(stats.movingTime).toBe(1000);
    near(stats.distance, 1400, metresOff(1400, 1000));
    expect(stats.movingDistance).toBe(stats.distance);
  });

  test('a standstill counts as elapsed but not moving, to the second', () => {
    const stats = routeStats(
      track({ seconds: 600, speed: 1.4 }, { seconds: 300, speed: 0 }, { seconds: 600, speed: 3 }),
    );
    expect(stats.elapsedTime).toBe(1500);
    expect(stats.movingTime).toBe(1200);
  });

  test.each([
    [0.9, 0],
    [1.1, 600],
  ])('at %s km/h, %s of 600 s are moving', (kmh, moving) => {
    expect(routeStats(track({ seconds: 600, speed: kmh / 3.6 })).movingTime).toBe(moving);
  });

  test('the rest speed can be set', () => {
    const points = track({ seconds: 600, speed: 0.8 });
    expect(routeStats(points).movingTime).toBe(600);
    expect(routeStats(points, 1609.344 / 1800).movingTime).toBe(0);
  });

  test('jitter of 2 m at a standstill is not movement', () => {
    const points = track(
      { seconds: 300, speed: 1.4 },
      { seconds: 600, speed: 0 },
      { seconds: 300, speed: 1.4 },
    ).map((p, i) => (i > 300 && i < 900 ? { ...p, ...destination(p, (i * 137) % 360, 2) } : p));
    const { movingTime } = routeStats(points);
    expect(movingTime).toBeGreaterThanOrEqual(600);
    // Half a window at each end of the rest.
    expect(movingTime).toBeLessThanOrEqual(615);
  });

  test('turning back costs at most the two segments at the turn', () => {
    const out = track({ seconds: 300, speed: 1.4 });
    const back = out.slice(0, -1).reverse();
    const points = [...out, ...back].map((p, i) => ({ ...p, time: i * 1000 }));
    const { movingTime } = routeStats(points);
    expect(movingTime).toBeGreaterThanOrEqual(598);
    expect(movingTime).toBeLessThanOrEqual(600);
  });
});

describe('gaps between points', () => {
  test('a gap covered at walking speed is moving, along the straight line', () => {
    const stats = routeStats([fix(0, 0), fix(10, 14), fix(610, 854), fix(620, 868)]);
    expect(stats.elapsedTime).toBe(620);
    expect(stats.movingTime).toBe(620);
    near(stats.distance, 868, metresOff(868, 3));
  });

  test('a gap with too little movement is a rest', () => {
    const stats = routeStats([fix(0, 0), fix(10, 14), fix(610, 30), fix(620, 44)]);
    expect(stats.elapsedTime).toBe(620);
    expect(stats.movingTime).toBe(20);
    near(stats.movingDistance, 28, metresOff(28, 2));
  });
});

test('out-of-order and duplicate points do not change the result', () => {
  const points = track({ seconds: 900, speed: 3 }, { seconds: 60, speed: 0 });
  const shuffled = points.map((_, i) => points[(i * 7) % points.length] as Point);
  const messy = [...shuffled, ...points.slice(100, 200)];
  expect(routeStats(messy)).toEqual(routeStats(points));
  expect(splits(messy)).toEqual(splits(points));
});

describe('pace', () => {
  test('average pace uses all time, moving pace only movement', () => {
    const stats = routeStats([fix(0, 0), fix(300, 1000), fix(400, 1000), fix(700, 2000)]);
    near(stats.averagePace, 350, 0.001);
    near(stats.movingPace, 300, 0.001);
  });

  test('per kilometre and per mile', () => {
    expect(pace(600, 2000)).toBe(300);
    expect(pace(960, 2 * MILE, MILE)).toBe(480);
  });

  test('no distance has no pace', () => {
    expect(pace(60, 0)).toBeUndefined();
  });
});

test.each([[[]], [[fix(0, 0)]]])('fewer than two points give zeros and no splits', (points) => {
  expect(routeStats(points)).toEqual({
    distance: 0,
    movingDistance: 0,
    elapsedTime: 0,
    movingTime: 0,
    averagePace: undefined,
    movingPace: undefined,
  });
  expect(splits(points)).toEqual([]);
});

describe('splits', () => {
  test('the time at a kilometre is interpolated inside the segment', () => {
    // 1000 m is a quarter into the 400 m segment run in 200 s, 2000 m halfway into the last.
    const result = splits([fix(0, 0), fix(300, 900), fix(500, 1300), fix(780, 2700)]);
    expect(result).toHaveLength(3);
    near(result[0]?.elapsedTime, 350, 0.01);
    near(result[1]?.elapsedTime, 290, 0.01);
    near(result[2]?.elapsedTime, 140, 0.01);
    expect(result.map((s) => s.distance).slice(0, 2)).toEqual([KILOMETRE, KILOMETRE]);
    near(result[2]?.distance, 700, metresOff(2700, 3));
  });

  test('one segment can hold several splits', () => {
    const result = splits([fix(0, 0), fix(1000, 3500)]);
    expect(result).toHaveLength(4);
    for (const split of result.slice(0, 3)) near(split.elapsedTime, 1000 / 3.5, 0.01);
    near(result[3]?.elapsedTime, 500 / 3.5, 0.01);
  });

  test('per mile', () => {
    const result = splits(track({ seconds: 1200, speed: 3 }), MILE);
    expect(result).toHaveLength(3);
    near(result[0]?.elapsedTime, MILE / 3, 0.5);
    near(result[2]?.distance, 3600 - 2 * MILE, metresOff(3600, 1200));
  });

  test('a rest counts in the split it falls in, but not as moving', () => {
    const result = splits([fix(0, 0), fix(100, 400), fix(200, 400), fix(500, 1600)]);
    near(result[0]?.elapsedTime, 350, 0.01);
    near(result[0]?.movingTime, 250, 0.01);
    near(result[1]?.movingTime, 150, 0.01);
  });

  test('a cut inside a rest divides its time, none of it moving', () => {
    const result = splits([fix(0, 0), fix(100, 900), fix(1100, 1100)]);
    near(result[0]?.elapsedTime, 600, 0.01);
    expect(result[0]?.movingTime).toBe(100);
    near(result[1]?.elapsedTime, 500, 0.01);
    expect(result[1]?.movingTime).toBe(0);
  });

  test('a rest after the last movement stays in the final split', () => {
    const result = splits([fix(0, 0), fix(100, 400), fix(160, 400)]);
    expect(result).toHaveLength(1);
    expect(result[0]?.elapsedTime).toBe(160);
    expect(result[0]?.movingTime).toBe(100);
  });

  test('they add up to the route', () => {
    const points = track(
      { seconds: 900, speed: 3 },
      { seconds: 90, speed: 0 },
      { seconds: 700, speed: 2 },
    );
    const stats = routeStats(points);
    const result = splits(points);
    near(sum(result.map((s) => s.distance)), stats.distance, 1e-6);
    near(sum(result.map((s) => s.elapsedTime)), stats.elapsedTime, 1e-6);
    near(sum(result.map((s) => s.movingTime)), stats.movingTime, 1e-6);
  });

  test('the moving distance leaves out what is covered at rest', () => {
    // 900 m moving, then 200 m in 1000 s: below 1 km/h.
    const [first, last] = splits([fix(0, 0), fix(100, 900), fix(1100, 1100)]);
    near(first?.movingDistance, 900, metresOff(900, 1));
    expect(last?.movingDistance).toBe(0);
  });

  test.each([0, -1, NaN])('a length of %s is refused', (length) => {
    expect(() => splits([], length)).toThrow(RangeError);
  });
});

describe('a recording in stretches', () => {
  const leg = (from: number, to: number, start: number, speed: number, segment: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => ({
      ...fix(from + i, start + i * speed),
      segment,
    }));
  // 700 m in 350 s, a pause of 10 minutes in which 5 km are covered, 1,500 m in 500 s,
  // a loss of signal of 60 s, 100 s of rest.
  const recording = extendTrack(EMPTY_TRACK, [
    ...leg(0, 350, 0, 2, 1),
    ...leg(950, 1450, 5700, 3, 2),
    ...leg(1510, 1610, 7200, 0, 2),
  ]);

  test('nothing between them counts', () => {
    const stats = trackStats(recording);
    near(stats.distance, 2200, metresOff(2200, 850));
    expect(stats.distance).toBeCloseTo(recording.distance, 9);
    expect(stats.elapsedTime).toBe(950);
    expect(stats.movingTime).toBe(850);
  });

  test('a split goes on after a pause without its time', () => {
    const result = trackSplits(recording);
    expect(result).toHaveLength(3);
    // 700 m at 2 m/s and 300 m at 3 m/s; 1,000 m at 3 m/s; 200 m at 3 m/s and the rest.
    near(result[0]?.movingTime, 350 + 100, 0.5);
    near(result[1]?.movingTime, 1000 / 3, 0.5);
    near(result[2]?.movingTime, 200 / 3, 0.5);
    near(result[2]?.elapsedTime, 200 / 3 + 100, 0.5);
  });

  test('a single fix gives zeros and no splits', () => {
    const one = extendTrack(EMPTY_TRACK, leg(0, 0, 0, 0, 1));
    expect(trackStats(one)).toEqual(routeStats([]));
    expect(trackSplits(one)).toEqual([]);
  });
});
