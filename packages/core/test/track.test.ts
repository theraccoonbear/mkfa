import geodesic from 'geographiclib-geodesic';
import { describe, expect, test } from 'vitest';
import { EMPTY_TRACK, extendTrack, MAX_GAP_MS, type SegmentedPoint } from '../src/index.ts';
import { fix } from './track.ts';

const at = (seconds: number, metres: number, segment = 1): SegmentedPoint => ({
  ...fix(seconds, metres),
  segment,
});
const walk = (from: number, to: number, segment = 1) =>
  Array.from({ length: to - from + 1 }, (_, i) => at(from + i, (from + i) * 1.5, segment));
const lengths = (points: Iterable<SegmentedPoint>) =>
  extendTrack(EMPTY_TRACK, points).stretches.map((s) => s.length);
// The relative error distance() is held to against GeographicLib, and its 1 mm per segment.
const near = (actual: number, expected: number, segments: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(expected * 1e-6 + segments * 0.001);

test('a recording without gaps is one stretch as long as GeographicLib says', () => {
  const points = walk(0, 600);
  const { stretches, distance } = extendTrack(EMPTY_TRACK, points);
  expect(stretches).toEqual([points]);
  let expected = 0;
  points.slice(1).forEach((to, i) => {
    const from = points[i] as SegmentedPoint;
    expected += geodesic.Geodesic.WGS84.Inverse(from.lat, from.lon, to.lat, to.lon).s12 ?? NaN;
  });
  near(distance, expected, 600);
});

test('what lies between two segments is neither drawn nor counted', () => {
  const { stretches, distance } = extendTrack(EMPTY_TRACK, [
    ...walk(0, 100, 1),
    ...walk(105, 200, 2),
  ]);
  expect(stretches.map((s) => s.length)).toEqual([101, 96]);
  near(distance, 1.5 * (100 + 95), 195);
});

test('nor is a loss of signal within a segment', () => {
  const { stretches, distance } = extendTrack(EMPTY_TRACK, [...walk(0, 100), ...walk(400, 500)]);
  expect(stretches.map((s) => s.length)).toEqual([101, 101]);
  near(distance, 1.5 * 200, 200);
});

test.each([
  [MAX_GAP_MS / 1000, [3]],
  [MAX_GAP_MS / 1000 + 1, [2, 1]],
])('%s s without a fix', (seconds, expected) => {
  expect(lengths([at(0, 0), at(1, 1), at(1 + seconds, 5)])).toEqual(expected);
});

test('points may arrive in batches of any size', () => {
  const points = [...walk(0, 50, 1), ...walk(90, 120, 1), ...walk(121, 150, 2)];
  const whole = extendTrack(EMPTY_TRACK, points);
  for (const size of [1, 7, 60]) {
    let track = extendTrack<SegmentedPoint>(EMPTY_TRACK, []);
    for (let i = 0; i < points.length; i += size) {
      track = extendTrack(track, points.slice(i, i + size));
    }
    expect(track.stretches).toEqual(whole.stretches);
    expect(track.distance).toBeCloseTo(whole.distance, 9);
  }
});

test('extending leaves the earlier track as it was', () => {
  const before = extendTrack(EMPTY_TRACK, walk(0, 5));
  extendTrack(before, walk(6, 9));
  expect(before.stretches.map((s) => s.length)).toEqual([6]);
});

describe('odd input', () => {
  test('a repeated time is skipped', () => {
    expect(lengths([at(0, 0), at(1, 1), at(1, 2), at(2, 2)])).toEqual([3]);
  });

  test('a clock that is set back begins a new stretch', () => {
    expect(lengths([at(5000, 0), at(5001, 1), at(0, 2), at(1, 3)])).toEqual([2, 2]);
  });

  test('an invalid position is skipped', () => {
    expect(lengths([at(0, 0), { ...at(1, 1), lat: NaN }, at(2, 2)])).toEqual([2]);
  });

  test('no points give no stretches', () => {
    expect(extendTrack(EMPTY_TRACK, [])).toEqual({ stretches: [], distance: 0 });
  });
});
