import geodesic from 'geographiclib-geodesic';
import type { Fix } from '../modules/recorder';

export const T0 = Date.UTC(2026, 0, 1, 12);

/** Seconds from one fix of the walk to the next. */
export const STEP = 5;

/** A computed walk in Devil's Lake State Park, with a fix every 10 m and 5 s: 2 m/s. */
export const walk = (from: number, to: number, segment = 1, step = STEP, metres = 10): Fix[] =>
  Array.from({ length: to - from }, (_, i) => {
    const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, (from + i) * metres);
    if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib gave no point');
    return { id: from + i + 1, segment, time: T0 + (from + i) * step * 1000, lat: lat2, lon: lon2 };
  });
