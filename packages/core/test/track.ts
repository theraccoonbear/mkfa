import geodesic from 'geographiclib-geodesic';
import type { LatLon, Point } from '../src/index.ts';

/** Devil's Lake State Park, Wisconsin. */
export const START: LatLon = { lat: 43.418, lon: -89.745 };
export const START_TIME = Date.UTC(2026, 0, 1, 12);

export function destination(from: LatLon, bearing: number, metres: number): LatLon {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(from.lat, from.lon, bearing, metres);
  if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib returned no point');
  return { lat: lat2, lon: lon2 };
}

/** A fix `metres` along one geodesic from START, `seconds` after START_TIME. */
export function fix(seconds: number, metres: number, extra: Partial<Point> = {}): Point {
  return { ...destination(START, 60, metres), time: START_TIME + seconds * 1000, ...extra };
}

/** One fix a second along that geodesic, through legs of constant speed. */
export function track(...legs: { seconds: number; speed: number }[]): Point[] {
  const points = [fix(0, 0)];
  let metres = 0;
  for (const { seconds, speed } of legs) {
    for (let i = 0; i < seconds; i++) points.push(fix(points.length, (metres += speed)));
  }
  return points;
}
