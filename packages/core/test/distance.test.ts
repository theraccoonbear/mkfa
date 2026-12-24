import geodesic from 'geographiclib-geodesic';
import { describe, expect, test } from 'vitest';
import { distance, routeDistance, type LatLon } from '../src/index.ts';

const wgs84 = geodesic.Geodesic.WGS84;

function reference(a: LatLon, b: LatLon): number {
  const { s12 } = wgs84.Inverse(a.lat, a.lon, b.lat, b.lon);
  if (s12 === undefined) throw new Error('GeographicLib returned no distance');
  return s12;
}

function destination(from: LatLon, bearing: number, metres: number): LatLon {
  const { lat2, lon2 } = wgs84.Direct(from.lat, from.lon, bearing, metres);
  if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib returned no point');
  return { lat: lat2, lon: lon2 };
}

const tolerance = (metres: number) => 0.001 + metres * 1e-6;
const latitudes = [-80, -45, -10, 0, 0.001, 30, 43.4, 60, 80];
const bearings = [0, 17, 45, 90, 135, 180, 251, 270, 333];

describe('distance agrees with GeographicLib', () => {
  describe.each(latitudes)('at latitude %s', (lat) => {
    test.each([-89.7, 0, 179.9999, -180])('and longitude %s', (lon) => {
      for (const bearing of bearings) {
        for (const metres of [0.5, 5, 50, 1000]) {
          const from = { lat, lon };
          const to = destination(from, bearing, metres);
          const expected = reference(from, to);
          expect(Math.abs(distance(from, to) - expected)).toBeLessThanOrEqual(tolerance(expected));
          expect(distance(to, from)).toBe(distance(from, to));
        }
      }
    });
  });
});

test('identical points are 0 m apart', () => {
  expect(distance({ lat: 43.4, lon: -89.7 }, { lat: 43.4, lon: -89.7 })).toBe(0);
});

test('a marathon of 10 m steps agrees with GeographicLib', () => {
  const points: LatLon[] = [{ lat: 43.418, lon: -89.745 }];
  let expected = 0;
  for (let i = 1; i <= 4220; i++) {
    const from = points[i - 1] as LatLon;
    const to = destination(from, (i * 7) % 360, 10);
    expected += reference(from, to);
    points.push(to);
  }
  expect(Math.abs(routeDistance(points) - expected)).toBeLessThanOrEqual(tolerance(expected));
});

test.each([[[]], [[{ lat: 1, lon: 1 }]]])('a route of fewer than two points is 0 m', (points) => {
  expect(routeDistance(points)).toBe(0);
});
