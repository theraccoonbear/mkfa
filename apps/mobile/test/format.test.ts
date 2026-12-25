import {
  formatDistance,
  formatHeight,
  formatPace,
  formatRadius,
  formatSpeed,
  spokenDistance,
  spokenHeight,
  spokenPace,
  spokenSpeed,
} from '../src/format';
import { distanceTicks, heightTicks } from '../src/history/axis';

// By definition a mile is 1,609.344 m and a foot 0.3048 m.
test('distances, heights and speeds in both units', () => {
  expect(formatDistance(16_093.44, 'km')).toBe('16.09 km');
  expect(formatDistance(16_093.44, 'mi')).toBe('10.00 mi');
  expect(spokenDistance(16_093.44, 'mi')).toBe('10.00 miles');
  expect(formatHeight(304.8, 'km')).toBe('305 m');
  expect(formatHeight(304.8, 'mi')).toBe('1000 ft');
  expect(spokenHeight(-0.3048, 'mi')).toBe('-1 feet');
  expect(formatHeight(-0.2, 'km')).toBe('0 m');
  expect(formatRadius(304.8, 'mi')).toBe('1000 ft');
  expect(formatRadius(3218.688, 'mi')).toBe('2.0 mi');
  expect(formatSpeed(10, 'km')).toBe('36.0 km/h');
  expect(formatSpeed(1609.344 / 360, 'mi')).toBe('10.0 mph');
  expect(spokenSpeed(1609.344 / 360, 'mi')).toBe('10.0 miles per hour');
});

test('pace, which an hour a kilometre is too slow for', () => {
  expect(formatPace(1000 / 305, 'km')).toBe('5:05 /km');
  expect(formatPace(1609.344 / 480, 'mi')).toBe('8:00 /mi');
  // 59.6 s are not shown as 60.
  expect(formatPace(1000 / 299.6, 'km')).toBe('5:00 /km');
  expect(spokenPace(1000 / 305, 'km')).toBe('5 minutes 5 seconds per kilometre');
  expect(formatPace(1000 / 3601, 'km')).toBeUndefined();
  expect(spokenPace(0, 'km')).toBeUndefined();
});

test.each([
  [8.02, 4, [0, 2, 4, 6, 8], 0],
  [8.02, 2, [0, 5], 0],
  [0.1, 4, [0, 0.05, 0.1], 2],
  [0.42, 5, [0, 0.1, 0.2, 0.3, 0.4], 1],
  [100, 6, [0, 20, 40, 60, 80, 100], 0],
  [7, 2, [0, 5], 0],
])('the distance axis to %s in at most %s steps', (length, most, expected, digits) => {
  const axis = distanceTicks(length, most);
  expect(axis.digits).toBe(digits);
  expect(axis.ticks.map((tick) => tick.toFixed(2))).toEqual(expected.map((t) => t.toFixed(2)));
});

test.each([
  ['a hill', 291, 421, 4, [250, 300, 350, 400, 450]],
  ['level ground is not made a mountain', 298, 302, 4, [260, 280, 300, 320, 340]],
  ['below sea level', -60, -5, 4, [-60, -40, -20, 0]],
  ['little room', 291, 421, 2, [200, 400, 600]],
])('the height axis: %s', (_, low, high, most, expected) => {
  expect(heightTicks(low, high, most, 50)).toEqual(expected);
});

test.each([1, 2, 3, 4])('the height axis in %s steps holds any range', (most) => {
  for (let low = -400; low < 4000; low += 37) {
    for (const span of [0, 1, 50, 99, 640, 8000]) {
      const ticks = heightTicks(low, low + span, most, 50);
      expect(ticks[0]).toBeLessThanOrEqual(low);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(low + span);
      // One step cannot hold every range between round numbers.
      expect(ticks.length - 1).toBeLessThanOrEqual(Math.max(2, most));
    }
  }
});
