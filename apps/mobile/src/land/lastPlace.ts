import type { LatLon } from '@mkfa/core';

export interface View extends LatLon {
  readonly zoom: number;
}

const KEY = 'mkfa.last-place';
/** From here on a map shows more detail than what is stored says. */
const MAX_STORED_ZOOM = 13;

let current: View | undefined;

/** Exact until the page is left; the browser keeps only the area, to about a kilometre (ADR-1058). */
export function rememberPlace(view: View): void {
  current = view;
  const coarse = {
    lat: Number(view.lat.toFixed(2)),
    lon: Number(view.lon.toFixed(2)),
    zoom: Math.min(view.zoom, MAX_STORED_ZOOM),
  };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(coarse));
  } catch {
    // Storage can be switched off: the next visit then starts with the overview.
  }
}

export function lastPlace(): View | undefined {
  if (current) return current;
  try {
    const { lat, lon, zoom } = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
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
