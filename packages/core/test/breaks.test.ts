import { describe, expect, test } from 'vitest';
import { breaksOf, EMPTY_TRACK, extendTrack, type SegmentedPoint } from '../src/index.ts';
import { fix } from './track.ts';

/** One point a second, at 1.5 m/s. */
const walk = (from: number, to: number, segment = 1): SegmentedPoint[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    ...fix(from + i, (from + i) * 1.5),
    segment,
  }));
const time = (seconds: number) => fix(seconds, 0).time;
const start = { id: 1, cause: 'START', startedAt: time(0) } as const;
const breaks = (
  segments: Parameters<typeof breaksOf>[0],
  points: readonly SegmentedPoint[],
  maxGap?: number,
) =>
  breaksOf(segments, extendTrack(EMPTY_TRACK, points, maxGap).stretches).map(
    ({ kind, from, to, before, after }) => ({
      kind,
      from: (from - time(0)) / 1000,
      to: (to - time(0)) / 1000,
      ends: [before, after].map((point) => point && (point.time - time(0)) / 1000),
    }),
  );

describe('a gap', () => {
  test('is more than 15 s without a position', () => {
    const one = [{ ...start, endedAt: time(100) }];
    expect(breaks(one, [...walk(0, 10), ...walk(25, 40)])).toEqual([]);
    expect(breaks(one, [...walk(0, 10), ...walk(26, 40), ...walk(70, 100)])).toEqual([
      { kind: 'gap', from: 10, to: 26, ends: [10, 26] },
      { kind: 'gap', from: 40, to: 70, ends: [40, 70] },
    ]);
  });

  test('is not a jump of the position, nor a clock that was set back', () => {
    const one = [{ ...start, endedAt: time(100) }];
    const far = { ...fix(21, 5000), segment: 1 };
    expect(breaks(one, [...walk(0, 20), far, ...walk(22, 40)])).toEqual([]);
    expect(breaks(one, [...walk(50, 60), ...walk(20, 40)])).toEqual([]);
  });

  test('is not in a file, whose sampling is unknown', () => {
    const one = [{ ...start, cause: 'IMPORT' as const, endedAt: time(500) }];
    expect(breaks(one, [...walk(0, 10), ...walk(400, 410)], Infinity)).toEqual([]);
  });
});

test('a pause lasts from one tap to the next, however near the positions are', () => {
  const segments = [
    { ...start, endedAt: time(12) },
    { id: 2, cause: 'RESUME', startedAt: time(20), endedAt: time(60) } as const,
  ];
  expect(breaks(segments, [...walk(0, 10), ...walk(23, 60, 2)])).toEqual([
    { kind: 'pause', from: 12, to: 20, ends: [10, 23] },
  ]);
});

test('an interruption lasts from the last position to the next', () => {
  const restarted = [
    start,
    { id: 2, cause: 'RESTART', startedAt: time(13), endedAt: time(60) } as const,
  ];
  expect(breaks(restarted, [...walk(0, 10), ...walk(14, 60, 2)])).toEqual([
    { kind: 'interruption', from: 10, to: 14, ends: [10, 14] },
  ]);
  // The user went on with it after the system had ended it.
  const resumed = [
    start,
    { id: 2, cause: 'RESUME', startedAt: time(300), endedAt: time(400) } as const,
  ];
  expect(breaks(resumed, [...walk(0, 10), ...walk(305, 400, 2)])).toEqual([
    { kind: 'interruption', from: 10, to: 305, ends: [10, 305] },
  ]);
});

test('all kinds in their order, also with a segment that has no position', () => {
  const segments = [
    { ...start, endedAt: time(50) },
    { id: 2, cause: 'RESUME', startedAt: time(60) } as const,
    { id: 3, cause: 'RESTART', startedAt: time(80), endedAt: time(200) } as const,
  ];
  const points = [...walk(0, 10), ...walk(40, 50), ...walk(90, 100, 3), ...walk(130, 200, 3)];
  expect(breaks(segments, points)).toEqual([
    { kind: 'gap', from: 10, to: 40, ends: [10, 40] },
    { kind: 'pause', from: 50, to: 60, ends: [50, undefined] },
    { kind: 'interruption', from: 60, to: 90, ends: [50, 90] },
    { kind: 'gap', from: 100, to: 130, ends: [100, 130] },
  ]);
  expect(breaks([], [])).toEqual([]);
  expect(breaks(segments, [])).toHaveLength(2);
});
