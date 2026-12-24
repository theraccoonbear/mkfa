import type { LatLon } from '@mkfa/core';

export function toLineString(route: readonly LatLon[]): GeoJSON.LineString {
  return { type: 'LineString', coordinates: route.map(({ lat, lon }) => [lon, lat]) };
}

/** West, south, east, north. Not meant for routes that cross the antimeridian. */
export function bounds(route: readonly LatLon[]): [number, number, number, number] {
  const lats = route.map((p) => p.lat);
  const lons = route.map((p) => p.lon);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}
