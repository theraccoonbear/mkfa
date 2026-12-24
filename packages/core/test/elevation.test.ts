import { describe, expect, test } from 'vitest';
import { elevationChange, type Point } from '../src/index.ts';

const profile = (...altitudes: (number | undefined)[]): Point[] =>
  altitudes.map((altitude, i) => ({
    lat: 43.418,
    lon: -89.745,
    time: i * 1000,
    ...(altitude === undefined ? {} : { altitude }),
  }));
const ramp = (from: number, to: number) =>
  Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + Math.sign(to - from) * i);

describe('elevation gain and loss', () => {
  test.each([
    ['a climb in small steps counts in full', ramp(100, 150), 50, 0],
    ['a descent in small steps counts in full', ramp(150, 100), 0, 50],
    ['hills add up', [...ramp(0, 40), ...ramp(39, 10), ...ramp(11, 60)], 90, 30],
    ['level ground has none', [200, 200, 200], 0, 0],
    ['a change of exactly the threshold does not count', [100, 110, 100], 0, 0],
    ['a change above the threshold counts from its turning points', [100, 111, 100], 11, 11],
    ['a dip below the threshold does not interrupt a climb', [100, 130, 122, 160], 60, 0],
    ['a small rise after the top does not count', [100, 130, 100, 108], 30, 30],
    ['a small dip before a climb moves its start', [100, 95, 125], 30, 0],
    ['below sea level', [-50, -20, -45], 30, 25],
    ['a single altitude has none', [100], 0, 0],
  ])('%s', (_, altitudes, gain, loss) => {
    expect(elevationChange(profile(...altitudes))).toEqual({ gain, loss });
  });

  test('noise of 5 m either way on level ground does not count', () => {
    const altitudes = Array.from({ length: 3600 }, (_, i) => 200 + ((i * 7) % 11) - 5);
    expect(Math.max(...altitudes) - Math.min(...altitudes)).toBe(10);
    expect(elevationChange(profile(...altitudes))).toEqual({ gain: 0, loss: 0 });
  });

  test('noise of 4 m either way moves a 300 m climb by at most 8 m', () => {
    const altitudes = ramp(0, 300).map((a, i) => a + ((i * 5) % 9) - 4);
    const change = elevationChange(profile(...altitudes));
    expect(change?.loss).toBe(0);
    expect(Math.abs((change?.gain ?? NaN) - 300)).toBeLessThanOrEqual(8);
  });

  test('the threshold can be set', () => {
    expect(elevationChange(profile(100, 105, 100), 2)).toEqual({ gain: 5, loss: 5 });
  });

  test('points are taken in time order', () => {
    expect(elevationChange(profile(100, 120, 140).reverse())).toEqual({ gain: 40, loss: 0 });
  });
});

describe('missing altitude', () => {
  test('points without it are skipped, and the change across them counts', () => {
    expect(elevationChange(profile(undefined, 100, undefined, NaN, 130, undefined))).toEqual({
      gain: 30,
      loss: 0,
    });
  });

  test.each([[[]], [profile(undefined, undefined)]])(
    'none at all gives no answer, not 0',
    (points) => {
      expect(elevationChange(points)).toBeUndefined();
    },
  );
});
