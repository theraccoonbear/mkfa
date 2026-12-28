import { isValidLatLon, type LatLon } from '@mkfa/core';

export function toLineString(route: readonly LatLon[]): GeoJSON.LineString {
  return { type: 'LineString', coordinates: route.map(({ lat, lon }) => [lon, lat]) };
}

/** A single point makes no line. */
export const toLines = (stretches: readonly (readonly LatLon[])[]): GeoJSON.MultiLineString => ({
  type: 'MultiLineString',
  coordinates: stretches
    .filter((stretch) => stretch.length > 1)
    .map((stretch) => toLineString(stretch).coordinates),
});

/** Those that have a place. */
export const toMultiPoint = (points: readonly LatLon[]): GeoJSON.MultiPoint => ({
  type: 'MultiPoint',
  coordinates: points.filter(isValidLatLon).map(({ lat, lon }) => [lon, lat]),
});

/** The last point, and the first if that is another one. */
export function ends(stretches: readonly (readonly LatLon[])[]) {
  const first = stretches.find((stretch) => stretch.length > 0)?.[0];
  const last = stretches.at(-1)?.at(-1);
  return { first: first === last ? undefined : first, last };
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

/** Metres in a degree of latitude, near enough for drawing. */
const DEGREE = 111_200;

/** Metres in a point of the screen, with the tiles of 512 points that MapLibre counts with. */
export const metresPerPoint = (lat: number, zoom: number) =>
  (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);

/** A part of a circle around a point, `width` degrees wide with its middle at `bearing`. */
export function sector(
  { lat, lon }: LatLon,
  bearing: number,
  width: number,
  metres: number,
): GeoJSON.Polygon {
  const height = metres / DEGREE;
  const across = height / Math.cos((lat * Math.PI) / 180);
  const steps = Math.ceil(width / 5);
  const arc = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((bearing + width * (i / steps - 0.5)) * Math.PI) / 180;
    return [lon + across * Math.sin(angle), lat + height * Math.cos(angle)];
  });
  return { type: 'Polygon', coordinates: [[[lon, lat], ...arc, [lon, lat]]] };
}

/** A circle for drawing, up to some tens of kilometres wide. */
export function circle({ lat, lon }: LatLon, metres: number): GeoJSON.Polygon {
  const height = metres / DEGREE;
  const width = height / Math.cos((lat * Math.PI) / 180);
  const ring = Array.from({ length: 65 }, (_, i) => {
    const angle = ((i % 64) / 32) * Math.PI;
    return [lon + width * Math.sin(angle), lat + height * Math.cos(angle)];
  });
  return { type: 'Polygon', coordinates: [ring] };
}
