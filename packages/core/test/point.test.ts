import { expect, test } from 'vitest';
import { orderedPoints, type Point } from '../src/index.ts';

const at = (time: number, extra: Partial<Point> = {}): Point => ({
  lat: 1,
  lon: 1,
  time,
  ...extra,
});

test('points out of time order are sorted, leaving the input alone', () => {
  const input = [at(3), at(1), at(2)];
  expect(orderedPoints(input).map((p) => p.time)).toEqual([1, 2, 3]);
  expect(input.map((p) => p.time)).toEqual([3, 1, 2]);
});

test('of points with the same time the most accurate is kept', () => {
  const best = at(1, { accuracy: 4 });
  expect(orderedPoints([at(1), at(1, { accuracy: 9 }), best, at(1, { accuracy: 5 })])).toEqual([
    best,
  ]);
});

test('of equally accurate points with the same time the first is kept', () => {
  const first = at(1, { lat: 2 });
  expect(orderedPoints([first, at(1)])).toEqual([first]);
});

test('points with an invalid position or time are dropped', () => {
  const good = at(1);
  expect(orderedPoints([at(NaN), at(0, { lat: 91 }), good, at(2, { lon: NaN })])).toEqual([good]);
});
