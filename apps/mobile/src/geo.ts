import type { LatLon } from '@mkfa/core';

export function toLineString(route: readonly LatLon[]): GeoJSON.LineString {
  return { type: 'LineString', coordinates: route.map(({ lat, lon }) => [lon, lat]) };
}

/** West, south, east, north. Not meant for routes that cross the antimeridian. */
export function bounds(route: readonly LatLon[]): [number, number, number, number] {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { lat, lon } of route) {
    west = Math.min(west, lon);
    south = Math.min(south, lat);
    east = Math.max(east, lon);
    north = Math.max(north, lat);
  }
  return [west, south, east, north];
}
