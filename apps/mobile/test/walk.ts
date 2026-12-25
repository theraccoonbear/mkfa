import geodesic from 'geographiclib-geodesic';
import type { Fix } from '../modules/recorder';

export const T0 = Date.UTC(2026, 0, 1, 12);

/** A computed walk of 10 m a second in Devil's Lake State Park. */
export const walk = (from: number, to: number, segment = 1): Fix[] =>
  Array.from({ length: to - from }, (_, i) => {
    const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, (from + i) * 10);
    if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib gave no point');
    return { id: from + i + 1, segment, time: T0 + (from + i) * 1000, lat: lat2, lon: lon2 };
  });
