import { describe, expect, test } from 'vitest';
import {
  EMPTY_TRACK,
  extendTrack,
  loadGeoid,
  profileColumns,
  trackElevation,
  type Geoid,
  type SegmentedPoint,
} from '../src/index.ts';
import { fix } from './track.ts';

/** A sea level 35 m below the ellipsoid everywhere. */
const flat: Geoid = {
  height: () => -35,
  elevation: ({ altitude }) =>
    altitude !== undefined && Number.isFinite(altitude) ? altitude + 35 : undefined,
};
const SPEED = 1.5;
/** One fix a second at 1.5 m/s; `altitude` by the seconds since the start. */
const walk = (
  from: number,
  to: number,
  altitude: (seconds: number) => number | undefined,
  segment = 1,
): SegmentedPoint[] =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const height = altitude(from + i);
    return {
      ...fix(from + i, (from + i) * SPEED, height === undefined ? {} : { altitude: height }),
      segment,
    };
  });
const elevationOf = (points: SegmentedPoint[]) =>
  trackElevation(extendTrack(EMPTY_TRACK, points), flat);
/** distance() is held to 1e-6 and 1 mm a step against GeographicLib. */
const near = (actual: number | undefined, metres: number, steps: number) =>
  expect(Math.abs((actual ?? NaN) - metres)).toBeLessThanOrEqual(metres * 1e-6 + steps * 0.001);

describe('the elevation of a recording', () => {
  test('a hill: its line, its ends, its extremes, climb and descent', () => {
    // Up 100 m in 200 s, down 60 m in 200 s.
    const hill = elevationOf(walk(0, 400, (s) => (s <= 200 ? s / 2 : 100 - (s - 200) * 0.3)));
    expect(hill?.lines.map((line) => line.length)).toEqual([401]);
    expect(hill?.first).toEqual({ distance: 0, elevation: 35 });
    expect(hill?.lowest).toBe(hill?.first);
    expect(hill?.highest.elevation).toBe(135);
    near(hill?.highest.distance, 300, 200);
    expect(hill?.last.elevation).toBeCloseTo(75, 9);
    near(hill?.last.distance, 600, 400);
    expect(hill?.gain).toBe(100);
    expect(hill?.loss).toBeCloseTo(60, 9);
    expect(hill?.partial).toBe(false);
  });

  test('uses the height above sea level at each position', async () => {
    // EGM2008 height at START by GeoidEval: see geoid.test.ts, with its tolerance.
    const at = trackElevation(
      extendTrack(
        EMPTY_TRACK,
        walk(0, 0, () => 260),
      ),
      await loadGeoid(),
    );
    expect(Math.abs((at?.first.elevation ?? NaN) - 295.3829)).toBeLessThan(0.5);
  });

  test('a rise during a pause is neither drawn nor counted', () => {
    const track = elevationOf([
      ...walk(0, 100, (s) => s * 0.2),
      ...walk(700, 800, (s) => 500 + (s - 700) * 0.3, 2),
    ]);
    expect(track?.lines.map((line) => line.length)).toEqual([101, 101]);
    expect(track?.gain).toBeCloseTo(20 + 30, 9);
    expect(track?.loss).toBe(0);
    // The second line begins where the first ended: a pause has no length.
    near(track?.lines[1]?.[0]?.distance, 150, 100);
    expect(track?.partial).toBe(false);
  });

  test.each([
    ['for 15 s are bridged', 114, [15 + 86], false],
    ['for longer cut the line', 115, [15 + 85], true],
  ])('missing altitudes %s', (_, until, after, partial) => {
    const track = elevationOf(
      walk(0, 200, (s) => (s > 99 && s < until ? undefined : 100 + s * 0.2)),
    );
    const lengths = track?.lines.map((line) => line.length) ?? [];
    expect(lengths).toHaveLength(partial ? 2 : 1);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(100 + (after[0] ?? 0) - 14);
    expect(track?.partial).toBe(partial);
    // The change across them is known, and counts.
    expect(track?.gain).toBeCloseTo(40, 9);
  });

  test.each([
    ['at the start', (s: number) => (s < 16 ? undefined : 5)],
    ['at the end', (s: number) => (s > 84 ? undefined : 5)],
  ])('altitudes missing %s are noticed', (_, altitude) => {
    expect(elevationOf(walk(0, 100, altitude))?.partial).toBe(true);
  });

  test('a stretch without any altitude is noticed', () => {
    const track = elevationOf([...walk(0, 100, () => 5), ...walk(200, 300, () => undefined, 2)]);
    expect(track?.lines).toHaveLength(1);
    expect(track?.partial).toBe(true);
  });

  test('a sparse file is one line, with the gap that its track was made with', () => {
    // A fix a minute, 6 m higher each.
    const sparse = walk(0, 600, (s) => s / 10).filter((_, i) => i % 60 === 0);
    const elevation = trackElevation(extendTrack(EMPTY_TRACK, sparse, Infinity), flat, Infinity);
    expect(elevation?.lines.map((line) => line.length)).toEqual([11]);
    near(elevation?.last.distance, 900, 10);
    expect(elevation?.gain).toBeCloseTo(60, 9);
    expect(elevation?.partial).toBe(false);
  });

  test('fixes that were left out for longer do not cut the line', () => {
    const points = walk(0, 200, (s) => 100 + s * 0.2).filter((_, i) => i < 100 || i >= 130);
    const track = extendTrack(EMPTY_TRACK, points, Infinity);
    const elevation = trackElevation(track, flat);
    expect(elevation?.lines.map((line) => line.length)).toEqual([171]);
    expect(elevation?.partial).toBe(false);
  });

  test('a single fix has an elevation and no climb', () => {
    const point = { distance: 0, elevation: 45 };
    expect(elevationOf(walk(0, 0, () => 10))).toEqual({
      lines: [[point]],
      first: point,
      last: point,
      lowest: point,
      highest: point,
      gain: 0,
      loss: 0,
      partial: false,
    });
  });

  test.each([
    ['no fixes', []],
    ['no altitude', walk(0, 10, () => undefined)],
    ['only invalid altitudes', walk(0, 10, () => NaN)],
  ])('%s: no answer', (_, points) => {
    expect(elevationOf(points)).toBeUndefined();
  });
});

describe('the profile in columns', () => {
  const line = (...points: [number, number][]) =>
    points.map(([distance, elevation]) => ({ distance, elevation }));

  test('a slope passes through a quarter of its height in each of four', () => {
    expect(profileColumns([line([0, 0], [100, 40])], 100, 4)).toEqual([
      [{ low: 0, high: 10 }],
      [{ low: 10, high: 20 }],
      [{ low: 20, high: 30 }],
      [{ low: 30, high: 40 }],
    ]);
  });

  test('a summit between two columns of many points is kept', () => {
    const points = Array.from({ length: 1001 }, (_, i): [number, number] => [
      i,
      i === 333 ? 90 : 7,
    ]);
    const columns = profileColumns([line(...points)], 1000, 10);
    expect(columns.map(([range]) => range?.high)).toEqual([7, 7, 7, 90, 7, 7, 7, 7, 7, 7]);
    expect(columns.map(([range]) => range?.low)).toEqual(Array(10).fill(7));
  });

  test('a step at a pause is two ranges with nothing between them', () => {
    const columns = profileColumns([line([0, 5], [50, 5]), line([50, 30], [100, 30])], 100, 3);
    expect(columns).toEqual([
      [{ low: 5, high: 5 }],
      [
        { low: 5, high: 5 },
        { low: 30, high: 30 },
      ],
      [{ low: 30, high: 30 }],
    ]);
  });

  test('lines that overlap in a column are one range', () => {
    const columns = profileColumns([line([0, 0], [10, 20]), line([10, 15], [20, 25])], 20, 1);
    expect(columns).toEqual([[{ low: 0, high: 25 }]]);
  });

  test('where nothing is known there is nothing', () => {
    expect(profileColumns([line([0, 1], [20, 1]), line([90, 1])], 100, 5)).toEqual([
      [{ low: 1, high: 1 }],
      [{ low: 1, high: 1 }],
      [],
      [],
      [{ low: 1, high: 1 }],
    ]);
  });

  test('a change on the spot is drawn upright', () => {
    expect(profileColumns([line([0, 1], [5, 1], [5, 9], [10, 9])], 10, 1)).toEqual([
      [{ low: 1, high: 9 }],
    ]);
  });
});
