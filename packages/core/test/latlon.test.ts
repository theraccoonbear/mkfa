import { expect, test } from 'vitest';
import { isValidLatLon } from '../src/index.ts';

test.each([
  [90, 180, true],
  [-90, -180, true],
  [90.1, 0, false],
  [0, -180.1, false],
  [NaN, 0, false],
  [0, Infinity, false],
])('isValidLatLon(%s, %s) is %s', (lat, lon, expected) => {
  expect(isValidLatLon({ lat, lon })).toBe(expected);
});
