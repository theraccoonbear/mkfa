import type { LatLon } from '@mkfa/core';
import type { StyleSpecification } from 'maplibre-gl';
import type { View } from '../land/lastPlace';
import { project, type Size } from '../land/parcelView';

/** West, south, east, north. */
export type Box = readonly [number, number, number, number];

/** OpenFreeMap's limits for one download that a user starts (ADR-1114). */
export const MAX_TILES = 3000;
export const MAX_BYTES = 50_000_000;
/** The estimate can be a quarter too low. */
export const MAX_ESTIMATE = 40_000_000;

/** From a map of some states to the most detailed tiles that there are. */
export const MIN_ZOOM = 5;
export const MAX_ZOOM = 14;

/** How far a kept area ends inside its last tiles, as a part of a tile: so rounding adds none. */
const INSET = 0.01;

const lonAt = (x: number) => x * 360 - 180;
const latAt = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
/** From 0 to 1 over the world, from the north-western corner. */
const unit = (place: LatLon) => {
  const { x, y } = project(place, 0);
  return { x: x / 512, y: y / 512 };
};

/** What a map of this size shows, north up. */
export function boxOf(view: View, { width, height }: Size): Box {
  const { x, y } = unit(view);
  const world = 512 * 2 ** view.zoom;
  const [dx, dy] = [width / 2 / world, height / 2 / world];
  return [lonAt(x - dx), latAt(y + dy), lonAt(x + dx), latAt(y - dy)];
}

/** The columns and rows of the tiles that a box touches. */
function tiles([west, south, east, north]: Box, zoom: number) {
  const n = 2 ** zoom;
  const index = (value: number) => Math.min(n - 1, Math.max(0, Math.floor(value * n)));
  const [first, last] = [unit({ lat: north, lon: west }), unit({ lat: south, lon: east })];
  return { west: index(first.x), east: index(last.x), north: index(first.y), south: index(last.y) };
}

/** The box of the whole tiles under it, or undefined across the edge of the world map. */
export function areaOf(box: Box): Box | undefined {
  if (box[0] < -180 || box[2] > 180 || box[0] >= box[2]) return undefined;
  const { west, east, north, south } = tiles(box, MAX_ZOOM);
  const n = 2 ** MAX_ZOOM;
  return [
    lonAt((west + INSET) / n),
    latAt((south + 1 - INSET) / n),
    lonAt((east + 1 - INSET) / n),
    latAt((north + INSET) / n),
  ];
}

const count = (box: Box, zoom: number) => {
  const { west, east, north, south } = tiles(box, zoom);
  return (east - west + 1) * (south - north + 1);
};

/** The sources of the map as they are today, to count with before the style is there. */
const USUAL: StyleSpecification['sources'] = {
  vector: { type: 'vector', maxzoom: 14 },
  raster: { type: 'raster', tileSize: 256, maxzoom: 6 },
};

/** How many tiles MapLibre loads for a box: as OfflineDownload in its source counts them. */
export function countTiles(box: Box, sources: StyleSpecification['sources'] = USUAL): number {
  let sum = 0;
  for (const source of Object.values(sources)) {
    if (source.type !== 'vector' && source.type !== 'raster' && source.type !== 'raster-dem') {
      continue;
    }
    const size = source.type === 'vector' ? 512 : (source.tileSize ?? 512);
    const closer = Math.round(Math.log2(512 / size));
    const from = Math.max(MIN_ZOOM + closer, source.minzoom ?? 0);
    const to = Math.min(MAX_ZOOM + closer, source.maxzoom ?? 22);
    for (let zoom = from; zoom <= to; zoom++) sum += count(box, zoom);
  }
  return sum;
}

/** Whether a kept area has every tile that a view needs. */
export function covers(area: Box, box: Box, zoom: number): boolean {
  const level = Math.min(MAX_ZOOM, Math.floor(zoom));
  if (level < MIN_ZOOM) return false;
  const [has, needs] = [tiles(area, level), tiles(box, level)];
  return (
    has.west <= needs.west &&
    has.east >= needs.east &&
    has.north <= needs.north &&
    has.south >= needs.south
  );
}

export const contains = ([west, south, east, north]: Box, { lat, lon }: LatLon) =>
  lon >= west && lon <= east && lat >= south && lat <= north;

/** Some tiles of the closest zoom, spread evenly, as column and row. */
export function sample(box: Box, side = 4): [x: number, y: number][] {
  const { west, east, north, south } = tiles(box, MAX_ZOOM);
  const spread = (from: number, to: number) => {
    const length = to - from + 1;
    const all = Array.from({ length: side }, (_, i) =>
      Math.floor(from + ((i + 0.5) * length) / side),
    );
    return [...new Set(all)];
  };
  return spread(west, east).flatMap((x) =>
    spread(north, south).map((y): [number, number] => [x, y]),
  );
}

/** Three fonts and the icons, whatever the area: measured on 2026-12-26, as the sizes below. */
const LETTERS = 6_900_000;
/** The mean size of a tile from zoom 5 to 11, which are few. */
const FAR_TILES = [200_000, 130_000, 120_000, 100_000, 110_000, 80_000, 50_000];
/** The tiles of zoom 12 to 14 together, as a multiple of those of zoom 14. */
const NEAR_TILES = 1.6;

/** Bytes to load, from the sizes of the sample. */
export function estimate(box: Box, sizes: readonly number[], withLetters: boolean): number {
  const mean = sizes.reduce((sum, size) => sum + size, 0) / Math.max(1, sizes.length);
  const far = FAR_TILES.reduce((sum, size, i) => sum + size * count(box, MIN_ZOOM + i), 0);
  return (withLetters ? LETTERS : 0) + far + NEAR_TILES * mean * count(box, MAX_ZOOM);
}

/** Metres from side to side, in the middle, and from top to bottom. */
export function extent([west, south, east, north]: Box): { width: number; height: number } {
  const degree = 111_200;
  const middle = ((south + north) / 2) * (Math.PI / 180);
  return {
    width: (east - west) * degree * Math.cos(middle),
    height: (north - south) * degree,
  };
}
