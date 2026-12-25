import type { LatLon } from '@mkfa/core';
import { area } from './area';

export interface View extends LatLon {
  readonly zoom: number;
}

/** Where a map starts that has no last place: southern Wisconsin and the Twin Cities. */
export const OVERVIEW: [west: number, south: number, east: number, north: number] = [
  -93.8, 42.4, -87.7, 45.3,
];
/** From here on a map shows more detail than what is stored says. */
const MAX_STORED_ZOOM = 13;

let current: View | undefined;

/** Exact until the page or the app ends; only the area is stored, to about a kilometre (ADR-1058). */
export function rememberPlace(view: View): void {
  current = view;
  const coarse = {
    lat: Number(view.lat.toFixed(2)),
    lon: Number(view.lon.toFixed(2)),
    zoom: Math.min(view.zoom, MAX_STORED_ZOOM),
  };
  try {
    area.write(JSON.stringify(coarse));
  } catch {
    // Storage can be switched off: the next start then has the overview.
  }
}

export function lastPlace(): View | undefined {
  if (current) return current;
  try {
    const { lat, lon, zoom } = JSON.parse(area.read() ?? '{}');
    const inRange = (value: unknown, min: number, max: number) =>
      typeof value === 'number' && value >= min && value <= max;
    if (inRange(lat, -90, 90) && inRange(lon, -180, 180) && inRange(zoom, 0, MAX_STORED_ZOOM)) {
      return { lat, lon, zoom };
    }
  } catch {
    // As if there were none.
  }
  return undefined;
}
