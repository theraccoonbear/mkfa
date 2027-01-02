import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { bounds } from '../geo';
import type { View } from './lastPlace';
import type { Land } from './useLandLookup';

/** The outlines in the answers, once each: the units of a condominium share theirs. */
export function outlinesOf(land: Land): readonly Outline[] {
  if (land.status !== 'asked') return [];
  const outlines = new Map<string, Outline>();
  for (const answer of land.answers) {
    for (const { outline } of answer.status === 'match' ? answer.records : []) {
      if (outline) outlines.set(JSON.stringify(outline), outline);
    }
  }
  return [...outlines.values()];
}

export interface Pixel {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The width of MapLibre's world at zoom 0, in pixels. */
const WORLD = 512;
/** Close enough for the smallest parcels; further in the map has nothing more to show. */
const PARCEL_ZOOM = 18;

/** Where MapLibre draws a place, counted from the north-western corner of the world. */
export function project({ lat, lon }: LatLon, zoom: number): Pixel {
  const world = WORLD * 2 ** zoom;
  const north = Math.asinh(Math.tan((lat * Math.PI) / 180));
  return { x: world * (0.5 + lon / 360), y: world * (0.5 - north / (2 * Math.PI)) };
}

/** The closest view of a box, given as west, south, east and north, with a margin around it. */
export function viewOf(
  [west, south, east, north]: readonly [number, number, number, number],
  { width, height }: Size,
  margin: number,
  maxZoom: number,
): View {
  const [low, high] = [
    project({ lat: south, lon: west }, 0),
    project({ lat: north, lon: east }, 0),
  ];
  const zoom = Math.log2(
    Math.min((width - 2 * margin) / (high.x - low.x), (height - 2 * margin) / (low.y - high.y)),
  );
  const middle = Math.PI * (1 - (low.y + high.y) / WORLD);
  return {
    lat: (Math.atan(Math.sinh(middle)) * 180) / Math.PI,
    lon: (west + east) / 2,
    zoom: Math.min(zoom, maxZoom),
  };
}

/** West, south, east and north of what a map of this size shows. */
export function boxOf(
  view: View,
  { width, height }: Size,
): readonly [west: number, south: number, east: number, north: number] {
  const { x, y } = project(view, 0);
  const scale = 2 * 2 ** view.zoom;
  const lon = (at: number) => (at / WORLD - 0.5) * 360;
  const lat = (at: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * at) / WORLD))) * 180) / Math.PI;
  return [
    lon(x - width / scale),
    lat(y + height / scale),
    lon(x + width / scale),
    lat(y - height / scale),
  ];
}

/**
 * The view that shows the parcels around `place`, or undefined where `view` already does.
 * A closer one has the points in `also` on it too.
 */
export function viewFor(
  parcels: readonly Outline[],
  place: LatLon,
  also: readonly LatLon[],
  view: View,
  size: Size,
): View | undefined {
  const rings = parcels.flat(2).map((ring) => ring.map(([lon, lat]) => ({ lat, lon })));
  const centre = project(view, view.zoom);
  const toPixel = (point: LatLon) => {
    const { x, y } = project(point, view.zoom);
    return { x: x - centre.x + size.width / 2, y: y - centre.y + size.height / 2 };
  };
  const change = changeFor(
    rings.map((ring) => ring.map(toPixel)),
    toPixel(place),
    size,
  );
  if (change === 'none') return undefined;
  if (change === 'closer') {
    return viewOf(bounds([...rings.flat(), ...also]), size, 48, PARCEL_ZOOM);
  }
  return { lat: place.lat, lon: place.lon, zoom: view.zoom - change.zoomOut };
}

/** Smaller than this on its longer side, a parcel is hidden by the mark of the place. */
const SMALL = 40;
/** The part of the way from the middle of the map to its edge within which a boundary is seen. */
const INNER = 0.8;

/**
 * How the map has to change for the parcel around `place` to be recognised: not at all, closer to
 * see it, or this many zoom levels further out, with the place in the middle, to see the nearest
 * boundary. Everything is in pixels of the map as it is, `rings` as they are drawn on it.
 */
export function changeFor(
  rings: readonly (readonly Pixel[])[],
  place: Pixel,
  { width, height }: Size,
): 'none' | 'closer' | { readonly zoomOut: number } {
  const xs = rings.flatMap((ring) => ring.map(({ x }) => x));
  const ys = rings.flatMap((ring) => ring.map(({ y }) => y));
  const extent = (values: number[]) =>
    values.reduce((a, b) => Math.max(a, b), -Infinity) -
    values.reduce((a, b) => Math.min(a, b), Infinity);
  if (Math.max(extent(xs), extent(ys)) < SMALL) return 'closer';
  const middle = { x: width / 2, y: height / 2 };
  if (reach(rings, middle, middle) <= INNER) return 'none';
  return { zoomOut: Math.max(0, Math.log2(reach(rings, place, middle) / INNER)) };
}

/** How far the boundary is from a point, where 1 is as far as from the middle of the map to its edge. */
function reach(rings: readonly (readonly Pixel[])[], from: Pixel, half: Pixel): number {
  let least = Infinity;
  for (const ring of rings) {
    let a: Pixel | undefined;
    for (const corner of ring) {
      const b = { x: (corner.x - from.x) / half.x, y: (corner.y - from.y) / half.y };
      if (a) {
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const along = Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy || 1)));
        least = Math.min(least, Math.max(Math.abs(a.x + along * dx), Math.abs(a.y + along * dy)));
      }
      a = b;
    }
  }
  return least;
}
