import { isValidLatLon, type LatLon } from '../latlon.ts';
import { readPng } from './png.ts';

// Heights of the ground from tiles in Web Mercator, whose pixels hold a height
// each, as their colour (ADR-1110):
// https://github.com/tilezen/joerd/blob/master/docs/formats.md

/** Pixels of 14 m at 43° north. More detail does not come closer to the ground (ADR-1110). */
export const TERRAIN_ZOOM = 13;
const SIZE = 256;
const TILES = 2 ** TERRAIN_ZOOM;
/** Pixels around the world. */
const WORLD = SIZE * TILES;

/** Metres above sea level; no land is lower or higher. */
const LOWEST = -500;
const HIGHEST = 9000;
/** Metres between two pixels next to each other: a wall, or a wrong value. */
const STEEPEST = 100;

/** Metres above sea level at the middle of each pixel, row after row; NaN where it cannot be. */
export type TerrainTile = Float32Array;
/** By their names. */
export type TerrainTiles = ReadonlyMap<string, TerrainTile>;

/** Throws when the file is not what a terrain tile is. */
export function readTerrainTile(png: Uint8Array): TerrainTile {
  const { channels, data } = readPng(png, SIZE);
  const byte = (at: number) => data[at] as number;
  const tile = new Float32Array(SIZE * SIZE);
  for (let i = 0, at = 0; i < tile.length; i++, at += channels) {
    const height = byte(at) * 256 + byte(at + 1) + byte(at + 2) / 256 - 32768;
    tile[i] = height >= LOWEST && height <= HIGHEST ? height : NaN;
  }
  return tile;
}

/** In pixels from the middle of the first one, eastwards and southwards. */
function pixelsTo({ lat, lon }: LatLon): readonly [x: number, y: number] {
  const sine = Math.sin((lat * Math.PI) / 180);
  return [
    ((lon + 180) / 360) * WORLD - 0.5,
    (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * WORLD - 0.5,
  ];
}

/** The world goes on in the east where it ends in the west. */
const wrapped = (column: number) => (column + WORLD) % WORLD;
/** As in the address of the tile: zoom, column and row. */
const nameOf = (column: number, row: number) =>
  `${TERRAIN_ZOOM}/${Math.floor(column / SIZE)}/${Math.floor(row / SIZE)}`;
const within = (row: number) => row >= 0 && row + 1 < WORLD;

/** The names of all tiles that the heights at these places are made of. */
export function terrainTilesAt(places: Iterable<LatLon>): Set<string> {
  const names = new Set<string>();
  let before = '';
  for (const place of places) {
    if (!isValidLatLon(place)) continue;
    const [x, y] = pixelsTo(place).map(Math.floor) as [number, number];
    const cell = `${x} ${y}`;
    if (cell === before || !within(y)) continue;
    before = cell;
    for (const column of [wrapped(x), wrapped(x + 1)]) {
      names.add(nameOf(column, y)).add(nameOf(column, y + 1));
    }
  }
  return names;
}

/**
 * Metres above sea level, between the four nearest pixels, also when they are
 * in different tiles. Undefined where one of them is missing or they cannot be true.
 */
export function terrainHeight(tiles: TerrainTiles, place: LatLon): number | undefined {
  if (!isValidLatLon(place)) return undefined;
  const [x, y] = pixelsTo(place);
  const row = Math.floor(y);
  if (!within(row)) return undefined;
  const pixel = (column: number, row: number) =>
    tiles.get(nameOf(column, row))?.[(row % SIZE) * SIZE + (column % SIZE)] ?? NaN;
  const [west, east] = [wrapped(Math.floor(x)), wrapped(Math.floor(x) + 1)];
  const corners = [pixel(west, row), pixel(east, row), pixel(west, row + 1), pixel(east, row + 1)];
  // Not a number, or false for one.
  if (!(Math.max(...corners) - Math.min(...corners) <= STEEPEST)) return undefined;
  const [northWest, northEast, southWest, southEast] = corners as [number, number, number, number];
  const right = x - Math.floor(x);
  const north = northWest + (northEast - northWest) * right;
  const south = southWest + (southEast - southWest) * right;
  return north + (south - north) * (y - row);
}
