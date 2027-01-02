import { expect, test } from 'vitest';
import {
  mapsAddressOf,
  PLACE_KINDS,
  readMapPlace,
  readSavedAddress,
} from '../src/saved-places/index.ts';

// Made-up places around a public landmark.
const LAKE = { lat: 43.418, lon: -89.745 };
const feature = (properties: object | null, coordinates: unknown = [-89.745, 43.418]) => ({
  properties: properties as Record<string, unknown> | null,
  geometry: { type: 'Point', coordinates },
});
const poi = (name: string, subclass: string, more: object = {}) => ({ name, subclass, ...more });

test('a place has its name, kind and position from the map', () => {
  const features = [feature(poi('Example Bakery', 'bakery', { class: 'cafe' }), [-89.7, 43.4])];
  expect(readMapPlace(features, LAKE)).toEqual({
    name: 'Example Bakery',
    kinds: ['cafe'],
    position: { lat: 43.4, lon: -89.7 },
  });
});

test('the nearest of several is taken, also among the points of one feature', () => {
  const far = feature(poi('Far', 'pub'), [-89.746, 43.418]);
  const near = feature(poi('Near', 'pub'), [-89.7438, 43.418]);
  // Nearer in degrees, but not on the ground.
  const north = feature(poi('North', 'pub'), [-89.745, 43.4189]);
  expect(readMapPlace([near, far, north], LAKE)?.name).toBe('Far');
  const many = {
    ...far,
    geometry: {
      type: 'MultiPoint',
      coordinates: [
        [-89, 43],
        [-89.7451, 43.418],
      ],
    },
  };
  expect(readMapPlace([far, many], LAKE)?.position).toEqual({ lat: 43.418, lon: -89.7451 });
});

test('roads, towns and what has no name or point are no places', () => {
  const features = [
    feature({ name: 'Example Town', class: 'town' }),
    feature({ name: 'Example Road', class: 'minor' }),
    feature({ subclass: 'bench' }),
    feature(poi(' ', 'bench')),
    feature(null),
    feature(poi('Broken', 'pub'), ['x', 91]),
    feature(poi('Broken', 'pub'), null),
    { properties: poi('Line', 'pub'), geometry: { type: 'LineString', coordinates: [[1, 2]] } },
    { properties: poi('Nothing', 'pub'), geometry: null },
  ];
  expect(readMapPlace(features, LAKE)).toBeUndefined();
});

test.each([
  ['restaurant', 'restaurant', 'restaurant'],
  ['books', 'shop', 'shop'],
  ['nature_reserve', 'park', 'hike'],
  ['camp_site', 'campsite', 'camping'],
  ['place_of_worship', 'place_of_worship', undefined],
])('%s in the class %s is %s', (subclass, group, kind) => {
  const found = readMapPlace([feature(poi('X', subclass, { class: group }))], LAKE);
  expect(found?.kinds).toEqual(kind ? [kind] : []);
  if (kind) expect(PLACE_KINDS).toContain(kind);
});

test('the address for Google Maps leads to the position', () => {
  const address = mapsAddressOf(LAKE);
  expect(address).toBe('https://www.google.com/maps/search/?api=1&query=43.418000%2C-89.745000');
  expect(readSavedAddress(address)).toMatchObject({ kind: 'place', position: LAKE });
});
