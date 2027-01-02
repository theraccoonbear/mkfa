/**
 * A map as OpenFreeMap has it, for keeping it (ADR-1114): vector tiles whose address changes every
 * week, with letters and icons. Every tile is land, with icons behind letters all over it.
 */
import { ground, land, png, SERVICE, STYLE_URL, type Answer } from './stand-in.mts';

export const icon = [200, 40, 200] as const;

/** A named place of the map, and where it is in every tile, as shares of its side. */
export const named = { name: 'Example Ridge', class: 'park', subclass: 'nature_reserve' };
export const NAMED_AT = [1, 3, 5, 7].map((eighth) => eighth / 8);

/** What the server does: which week it has, and what it answers no more. */
export interface Week {
  readonly week: number;
  /** Only the first letters, as when the connection is lost in the middle of a download. */
  readonly fewLetters?: boolean;
  readonly noTiles?: boolean;
}

const style = {
  version: 8,
  sources: { map: { type: 'vector', url: `${SERVICE}/planet` } },
  sprite: `${SERVICE}/sprites/icons`,
  glyphs: `${SERVICE}/fonts/{fontstack}/{range}.pbf`,
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': `rgb(${ground.join()})` } },
    {
      id: 'land',
      type: 'fill',
      source: 'map',
      'source-layer': 'land',
      paint: { 'fill-color': `rgb(${land.join()})`, 'fill-antialias': false },
    },
    {
      // Not "place": the app has a layer of that name, which would replace it.
      id: 'name',
      type: 'symbol',
      source: 'map',
      'source-layer': 'place',
      layout: {
        'icon-image': 'spot',
        'icon-allow-overlap': true,
        // The icon is as large as the letters on it, and tiny without them. The letters draw
        // nothing, so that the whole icon is seen.
        'icon-text-fit': 'both',
        'text-field': ['get', 'name'],
        'text-font': ['Test'],
        'text-size': 24,
        'text-allow-overlap': true,
      },
      // By feature, because the emulator's own GL loses what is the same for all of them
      // (maplibre-native#3648).
      paint: { 'icon-opacity': ['case', ['has', 'name'], 1, 0] },
    },
    {
      id: 'named',
      type: 'circle',
      source: 'map',
      'source-layer': 'poi',
      paint: { 'circle-radius': 8, 'circle-color': `rgb(${icon.join()})` },
    },
  ],
};

// Protocol Buffers, as far as tiles and letters need them.
function varint(value: number): Buffer {
  const bytes = [];
  for (; value > 127; value = Math.floor(value / 128)) bytes.push((value % 128) + 128);
  return Buffer.from([...bytes, value]);
}
const number = (field: number, value: number) => Buffer.concat([varint(field * 8), varint(value)]);
function bytes(field: number, ...parts: (Buffer | string)[]): Buffer {
  const body = Buffer.concat(parts.map((part) => Buffer.from(part)));
  return Buffer.concat([varint(field * 8 + 2), varint(body.length), body]);
}
const zigzag = (value: number) => (value < 0 ? -2 * value - 1 : 2 * value);

const EXTENT = 4096;
const [MOVE, LINES, CLOSE] = [1 + 8, 2 + 3 * 8, 7 + 8];
/** With a feature for each geometry. Their first value belongs to the first key and so on. */
const layer = (
  name: string,
  type: number,
  geometries: number[][],
  values: Record<string, string>,
) =>
  bytes(
    3,
    bytes(1, name),
    ...geometries.map((geometry) =>
      bytes(
        2,
        bytes(2, Buffer.from(Object.keys(values).flatMap((_, i) => [i, i]))),
        number(3, type),
        bytes(4, ...geometry.map(varint)),
      ),
    ),
    ...Object.keys(values).map((key) => bytes(3, key)),
    ...Object.values(values).map((value) => bytes(4, bytes(1, value))),
    number(5, EXTENT),
    number(15, 2),
  );
/** Points in rows and columns, each from the one before. */
function points(side: number): number[] {
  const step = EXTENT / side;
  const moves = Array.from({ length: side * side }, (_, i) =>
    i === 0 ? [step / 2, step / 2] : i % side === 0 ? [(1 - side) * step, step] : [step, 0],
  );
  return [1 + moves.length * 8, ...moves.flat().map(zigzag)];
}
/** One point, as shares of the tile's side. */
const at = (...shares: number[]) => [MOVE, ...shares.map((share) => zigzag(share * EXTENT))];
/** The specification of vector tiles 2.1: a square over the tile, and two grids of points. */
const tile = Buffer.concat([
  layer(
    'land',
    3,
    [[MOVE, 0, 0, LINES, ...[EXTENT, 0, 0, EXTENT, -EXTENT, 0].map(zigzag), CLOSE]],
    {
      name: 'A',
    },
  ),
  layer('place', 1, [points(8)], { name: 'A' }),
  // A feature for each place, as in the tiles of OpenFreeMap: of a feature with many points MapLibre
  // Native gives only the first.
  layer(
    'poi',
    1,
    NAMED_AT.flatMap((y) => NAMED_AT.map((x) => at(x, y))),
    named,
  ),
]);

/** The letter "A" as an empty square of 24 pixels with a border of 3, and nothing else. */
function letters(range: string): Buffer {
  const square = [
    number(1, 65),
    bytes(2, Buffer.alloc(30 * 30)),
    number(3, 24),
    number(4, 24),
    number(5, zigzag(0)),
    number(6, zigzag(-6)),
    number(7, 27),
  ];
  const glyphs = range === '0-255' ? [bytes(3, ...square)] : [];
  return bytes(1, bytes(1, 'Test'), bytes(2, range), ...glyphs);
}

const SPOT = 4;
const spot = (scale: number) => ({
  spot: { x: 0, y: 0, width: SPOT * scale, height: SPOT * scale, pixelRatio: scale },
});
const json = (value: unknown): Answer => ({
  type: 'application/json',
  body: Buffer.from(JSON.stringify(value)),
});

/** The answer to a request, or `lost` where the connection breaks. */
export function answerDated(url: string, now: Week): Answer | 'lost' | undefined {
  if (url === STYLE_URL) return json(style);
  if (url === `${SERVICE}/planet`) {
    const tiles = [`${SERVICE}/planet/week-${now.week}/{z}/{x}/{y}.pbf`];
    return json({ tilejson: '3.0.0', tiles, minzoom: 0, maxzoom: 14 });
  }
  if (url.startsWith(`${SERVICE}/planet/week-`)) {
    if (now.noTiles) return 'lost';
    if (!url.startsWith(`${SERVICE}/planet/week-${now.week}/`)) return undefined;
    return { type: 'application/vnd.mapbox-vector-tile', body: tile };
  }
  const [, range] = /\/fonts\/Test\/(\d+-\d+)\.pbf$/.exec(url) ?? [];
  if (range !== undefined) {
    if (now.fewLetters && parseInt(range) >= 1024) return 'lost';
    return { type: 'application/x-protobuf', body: letters(range) };
  }
  const [, double, type] = /\/sprites\/icons(@2x)?\.(json|png)$/.exec(url) ?? [];
  const scale = double ? 2 : 1;
  if (type === 'json') return json(spot(scale));
  if (type === 'png') return { type: 'image/png', body: png(SPOT * scale, icon) };
  return undefined;
}
