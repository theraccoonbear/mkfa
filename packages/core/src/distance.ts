import type { LatLon } from './latlon.ts';

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const RAD = Math.PI / 180;

/**
 * Metres between two points on the WGS84 ellipsoid, from its radii of
 * curvature at the middle latitude. Meant for consecutive GPS points: accuracy
 * falls off with distance and towards the poles (see the tests for the bounds).
 */
export function distance(a: LatLon, b: LatLon): number {
  const sin = Math.sin(((a.lat + b.lat) / 2) * RAD);
  const cos = Math.sqrt(1 - sin * sin);
  const w2 = 1 - E2 * sin * sin;
  const primeVertical = A / Math.sqrt(w2);
  const meridional = (primeVertical * (1 - E2)) / w2;
  let dLon = Math.abs(b.lon - a.lon);
  if (dLon > 180) dLon = 360 - dLon;
  return Math.hypot(meridional * (b.lat - a.lat) * RAD, primeVertical * cos * dLon * RAD);
}

/** Metres along the points in order; 0 for fewer than two points. */
export function routeDistance(points: Iterable<LatLon>): number {
  let total = 0;
  let previous: LatLon | undefined;
  for (const point of points) {
    if (previous) total += distance(previous, point);
    previous = point;
  }
  return total;
}
