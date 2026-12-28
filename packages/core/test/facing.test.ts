import { expect, test } from 'vitest';
import {
  compassPoint,
  directionOf,
  errorOf,
  FacingFollower,
  type CompassReading,
  type MagneticField,
} from '../src/facing.ts';

type Quaternion = readonly [x: number, y: number, z: number, w: number];

/** A turn around an axis by the right-hand rule. */
const turn = (axis: 'x' | 'y' | 'z', degrees: number): Quaternion => {
  const half = (degrees * Math.PI) / 360;
  const at = (name: string) => (name === axis ? Math.sin(half) : 0);
  return [at('x'), at('y'), at('z'), Math.cos(half)];
};
/** Hamilton's product: `b` first, or around the axes of the phone after `a`. */
const times = ([ax, ay, az, aw]: Quaternion, [bx, by, bz, bw]: Quaternion): Quaternion => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];

/** A quiet place with a field like that of Wisconsin. */
const here: MagneticField = { declination: 0, horizontal: 18, total: 53 };
const reading = ([x, y, z, w]: Quaternion, more: Partial<CompassReading> = {}): CompassReading => ({
  ...{ time: 0, x, y, z, w, accuracy: 0.1, status: 3, strength: 53, screen: 0 },
  ...more,
});
const bearingOf = (held: CompassReading) => {
  const direction = directionOf(held);
  if (!direction) return undefined;
  return (Math.round((Math.atan2(direction.east, direction.north) * 180) / Math.PI) + 360) % 360;
};

// By Android's documentation of the axes: x to the right, y up along the screen, z out of it; in the
// world east, magnetic north and up. A phone that lies flat with its top to the north turns nothing.
const flat = turn('z', 0);
const upright = turn('x', 90);

test.each([
  ['flat, to the north', flat, 0, 0],
  ['flat, to the east', turn('z', -90), 0, 90],
  ['flat, to the west', turn('z', 90), 0, 270],
  ['tilted as in the hand', turn('x', 40), 0, 0],
  ['between flat and upright', times(turn('z', -120), turn('x', 57)), 0, 120],
  ['upright, its back to the north', upright, 0, 0],
  ['upright, its back to the east', times(turn('z', -90), upright), 0, 90],
  ['leaning back over the head', times(turn('z', -90), turn('x', 130)), 0, 90],
  // Turned to the left, its right side is up, which Android calls ROTATION_90.
  ['flat in landscape, its right side to the north', turn('z', 90), 90, 0],
  ['flat in landscape, its left side to the north', turn('z', -90), 270, 0],
  ['upright in landscape, its right side up', times(upright, turn('z', 90)), 90, 0],
  ['upright in landscape, its left side up', times(upright, turn('z', -90)), 270, 0],
  ['upright on its side, with a picture that does not turn', times(upright, turn('z', 90)), 0, 0],
  ['screen down', turn('y', 180), 0, undefined],
] as const)('%s', (_, held, screen, wanted) => {
  expect(bearingOf(reading(held, { screen }))).toBe(wanted);
});

// Rows of the test values that NOAA publishes with the World Magnetic Model of 2025: declination in
// degrees, then H, X (north), Y (east) and F in nanotesla.
test.each([
  [-99.77, 1504.298146, -255.388723, -1482.460628, 56214.419888],
  [27.96, 22106.041373, 19526.532799, 10362.990981, 38431.724126],
  [-33.14, 18154.870136, 15201.438652, -9925.501123, 35822.382382],
  [0.51, 34803.980117, 34802.613433, 308.431881, 46166.554053],
])('a phone along a needle with the declination %d', (declination, h, north, east, total) => {
  const field = { declination, horizontal: h / 1000, total: total / 1000 };
  const facing = new FacingFollower().next(reading(flat, { strength: total / 1000 }), field);
  const wanted = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
  expect(facing.state === 'known' && facing.bearing).toBeCloseTo(wanted, 1);
});

test('the error is that of the phone, or a cautious one, or none for a poor compass', () => {
  const error = (more: Partial<CompassReading>) => errorOf(reading(flat, more), 53, here);
  expect(error({ accuracy: Math.PI / 6 })).toBeCloseTo(30);
  expect(error({ accuracy: -1 })).toBe(30);
  // Android's own rotation vector leaves a zero there.
  expect(error({ accuracy: 0 })).toBe(30);
  expect(error({ accuracy: -1, status: 2 })).toBe(45);
  expect(error({ status: 1 })).toBeUndefined();
  expect(error({ status: 0 })).toBeUndefined();
  expect(error({ status: NaN })).toBeUndefined();
});

test('a field that is not that of the earth makes the error larger', () => {
  const error = (strength: number, field = here) =>
    errorOf(reading(flat, { accuracy: 0.01 }), strength, field);
  // Half of the horizontal part, across it, turns the needle by asin(1/2).
  expect(error(53 + 9)).toBeCloseTo(30);
  expect(error(53 - 9)).toBeCloseTo(30);
  expect(error(53 + 18)).toBeUndefined();
  expect(error(120)).toBeUndefined();
  // Near the magnetic pole a needle says little.
  expect(error(56 + 1.4, { declination: 0, horizontal: 1.5, total: 56 })).toBeGreaterThan(45);
});

test('the cone is wider for a larger error, and gone beyond 45 degrees', () => {
  const follower = new FacingFollower();
  const widths = [5, 15, 16, 30, 31, 45, 46, 44, 41, 29, 26, 14, 11].map((degrees, i) => {
    const facing = follower.next(
      reading(flat, { time: i * 100, accuracy: (degrees * Math.PI) / 180 - 1e-9 }),
      here,
    );
    return facing.state === 'known' ? facing.width : facing.state;
  });
  expect(widths).toEqual([
    ...[30, 30, 60, 60, 90, 90, 'unreliable'],
    // On the way back it has to be clearly better.
    ...['unreliable', 90, 90, 60, 60, 30],
  ]);
});

test('it turns through north, and stands still in the noise', () => {
  const follower = new FacingFollower();
  const at = (time: number, bearing: number) =>
    follower.next(reading(turn('z', -bearing), { time }), here);
  const first = at(0, 358);
  expect(first).toMatchObject({ state: 'known', bearing: expect.closeTo(358) });
  expect(at(100, 359)).toBe(first);
  expect(at(200, 0)).toBe(first);
  const bearings = Array.from({ length: 20 }, (_, i) => at(300 + i * 100, 10)).map((facing) =>
    facing.state === 'known' ? (facing.bearing + 180) % 360 : NaN,
  );
  // From 178 to 190 when turned by half a circle: never the long way round.
  for (const [i, bearing] of bearings.entries()) {
    expect(bearing).toBeGreaterThanOrEqual(bearings[i - 1] ?? 178 - 1e-9);
  }
  expect(Math.abs((bearings.at(-1) ?? 0) - 190)).toBeLessThan(3);
});

test('after a pause the old direction is forgotten', () => {
  const follower = new FacingFollower();
  follower.next(reading(flat), here);
  const later = follower.next(reading(turn('z', -90), { time: 5000 }), here);
  expect(later).toMatchObject({ bearing: expect.closeTo(90) });
});

test('without a direction there is no bearing, and no complaint about the compass', () => {
  expect(new FacingFollower().next(reading(turn('y', 180)), here)).toEqual({ state: 'unclear' });
});

test.each([
  [0, 'north'],
  [22, 'north'],
  [23, 'north-east'],
  [90, 'east'],
  [180, 'south'],
  [337, 'north-west'],
  [338, 'north'],
  [359.9, 'north'],
])('%d degrees is %s', (bearing, point) => expect(compassPoint(bearing)).toBe(point));
