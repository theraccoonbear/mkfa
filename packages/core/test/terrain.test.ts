import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import {
  EMPTY_TRACK,
  extendTrack,
  heightChange,
  judgeFixes,
  trackElevation,
  type LatLon,
  type SegmentedPoint,
} from '../src/index.ts';
import {
  readTerrainTile,
  TERRAIN_THRESHOLD,
  terrainElevation,
  terrainHeight,
  terrainTilesAt,
  type TerrainTile,
} from '../src/terrain/index.ts';
import {
  along,
  GROUND_PATHS,
  recordedTiles,
  SPACING,
  surveyed,
  TILE_NAMES,
  tilePng,
  walkOn,
} from './ground.ts';
import { receiveOn, smooth, WOBBLES, type Wobble } from './wobble.ts';

const tiles = recordedTiles();
const heightAt = (place: LatLon) => terrainHeight(tiles, place) ?? NaN;
const climb = (heights: readonly number[], threshold = TERRAIN_THRESHOLD) =>
  heightChange(heights, threshold)?.gain ?? NaN;
const [, , , rough] = WOBBLES as [Wobble, Wobble, Wobble, Wobble];
const pathOf = (name: string) => {
  const path = GROUND_PATHS.find((one) => one.name === name);
  if (!path) throw new Error('no such path');
  return path;
};

describe('heights agree with USGS 3DEP', () => {
  const off = GROUND_PATHS.flatMap((path) => {
    const survey = surveyed(path);
    return along(path, SPACING).map((place, i) => Math.abs(heightAt(place) - (survey[i] ?? NaN)));
  }).sort((a, b) => a - b);

  test('half of them within 1.5 m, 95% within 5.5 m, all within 15 m', () => {
    expect(off.length).toBeGreaterThan(4900);
    expect(off.every(Number.isFinite)).toBe(true);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(1.5);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(5.5);
    expect(off.at(-1)).toBeLessThan(15);
  });

  test('also from one tile to the next', () => {
    // By the definition of the tiles, column 2054 of 8192 begins at this longitude.
    const border = (2054 / 8192) * 360 - 180;
    const across = Array.from({ length: 41 }, (_, i) => ({
      lat: 43.4235,
      lon: border + (i - 20) * 1e-5,
    }));
    const heights = across.map(heightAt);
    expect(terrainTilesAt(across).size).toBeGreaterThan(1);
    // 0.8 m from one to the next, on a lake or a gentle shore.
    for (const [i, height] of heights.entries()) {
      expect(Math.abs(height - (heights[i - 1] ?? height))).toBeLessThan(0.8);
    }
  });
});

describe('climb agrees with USGS 3DEP', () => {
  // The last one runs across a slope of 30 to 40 degrees: see ADR-1110.
  test.each(GROUND_PATHS.slice(0, -1).map(({ name }) => name))('%s', (name) => {
    const path = pathOf(name);
    const expected = climb(surveyed(path));
    const { fixes } = receiveOn(walkOn(path), rough, 1);
    const route = smooth(fixes, judgeFixes(fixes));
    // Low hills are a little lower in the tiles.
    const room = Math.max(6, expected * 0.18);
    expect(Math.abs(climb(route.map(heightAt)) - expected)).toBeLessThan(room);
  });

  test('where the received altitudes make a walk of an hour on the lake climb', () => {
    const { fixes } = receiveOn(walkOn(pathOf('on the lake')), rough, 1);
    const route = smooth(fixes, judgeFixes(fixes));
    expect(climb(route.map(({ altitude = NaN }) => altitude))).toBeGreaterThan(50);
    expect(climb(route.map(heightAt))).toBeLessThan(6);
  });
});

test('which tiles a way needs: none for no place, and those next to a border', () => {
  expect(terrainTilesAt([])).toEqual(new Set());
  expect(
    terrainTilesAt([
      { lat: 91, lon: 0 },
      { lat: NaN, lon: 0 },
    ]),
  ).toEqual(new Set());
  expect(terrainTilesAt([{ lat: 43.418, lon: -89.75 }])).toEqual(new Set(['13/2053/2997']));
  expect(terrainTilesAt(GROUND_PATHS.flatMap((path) => along(path, SPACING)))).toEqual(
    new Set(TILE_NAMES),
  );
  // Around latitude 0 and the 180th meridian four tiles meet.
  expect([...terrainTilesAt([{ lat: 0, lon: 180 }])].sort()).toEqual([
    '13/0/4095',
    '13/0/4096',
    '13/8191/4095',
    '13/8191/4096',
  ]);
  // Web Mercator ends at 85 degrees.
  expect(
    terrainTilesAt([
      { lat: 86, lon: 0 },
      { lat: -90, lon: 0 },
    ]),
  ).toEqual(new Set());
});

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}

/** A tile with one filter for all rows, from the colour of each pixel. */
function png(
  colour: (x: number, y: number) => readonly number[],
  { size = 256, type = 2, depth = 8, interlaced = 0, filter = 0 } = {},
): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([depth, type, 0, 0, interlaced], 8);
  const rows = Array.from({ length: size }, (_, y) => [
    filter,
    ...Array.from({ length: size }, (_, x) => colour(x, y)).flat(),
  ]);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(rows.flat()))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('reading a tile', () => {
  // The example of https://github.com/tilezen/joerd/blob/master/docs/formats.md
  const example = [137, 219, 68];

  test('the example of the format', () => {
    const tile = readTerrainTile(png(() => example));
    expect(tile).toHaveLength(65_536);
    expect(new Set(tile)).toEqual(new Set([2523.265625]));
    expect(readTerrainTile(png(() => [...example, 0], { type: 6 }))[0]).toBe(2523.265625);
  });

  test('the recorded tiles have every kind of row that is not trivial', () => {
    const heights = tiles.get('13/2053/2997') ?? [];
    // The lowest and the highest place of the park: the lake, and its bluffs of 150 m.
    expect(Math.min(...heights)).toBeGreaterThan(230);
    expect(Math.max(...heights)).toBeLessThan(460);
  });

  test('no land is that high or that deep', () => {
    // 0, 0, 0 is -32768 m, and 255, 255, 255 is 32768 m.
    for (const wrong of [
      [0, 0, 0],
      [255, 255, 255],
      [100, 0, 0],
    ]) {
      expect(readTerrainTile(png(() => wrong)).every(Number.isNaN)).toBe(true);
    }
  });

  test.each([
    ['nothing', new Uint8Array()],
    ['a page to sign in to a network', Buffer.from('<html>43.418, -89.745</html>')],
    ['a file that is cut off', tilePng('13/2053/2997').subarray(0, 50_000)],
    ['a file without its end', tilePng('13/2053/2997').subarray(0, -12)],
    ['another size', png(() => example, { size: 128 })],
    ['a palette', png(() => [1], { type: 3 })],
    ['16 bits', png(() => [...example, ...example], { depth: 16 })],
    ['interlaced', png(() => example, { interlaced: 1 })],
    ['an unknown filter', png(() => example, { filter: 5 })],
    ['too few bytes', png(() => example.slice(1))],
    ['too many bytes', png(() => [...example, 0])],
  ])('%s is refused, without a word of what it says', (_, file) => {
    expect(() => readTerrainTile(file)).toThrow(/PNG/);
    expect(() => readTerrainTile(file)).not.toThrow(/43\.4/);
  });
});

describe('a wrong height never becomes a climb', () => {
  const path = pathOf('across the valley');
  const track = (places: readonly LatLon[], every = 1000) =>
    extendTrack(
      EMPTY_TRACK,
      places.map((place, i): SegmentedPoint => ({ ...place, time: i * every, segment: 1 })),
      Infinity,
    );
  const way = track(along(path, SPACING));
  /** The recorded tiles, with another height in some columns of the eastern ones. */
  const changed = (from: number, to: number, height: number) =>
    new Map<string, TerrainTile>(
      [...tiles].map(([name, tile]) => [
        name,
        name.startsWith('13/2054')
          ? tile.map((as, i) => (i % 256 >= from && i % 256 < to ? height : as))
          : tile,
      ]),
    );
  const expected = climb(surveyed(path));

  test('as recorded', () => {
    expect(Math.abs((terrainElevation(way, tiles)?.gain ?? NaN) - expected)).toBeLessThan(10);
    expect(terrainElevation(way, tiles)?.partial).toBe(false);
  });

  test('a small hole is bridged', () => {
    const found = terrainElevation(way, changed(100, 104, NaN));
    expect(Math.abs((found?.gain ?? NaN) - expected)).toBeLessThan(10);
  });

  test('a single wild value is left out', () => {
    for (const wild of [0, 3000]) {
      const found = terrainElevation(way, changed(100, 101, wild));
      expect(Math.abs((found?.gain ?? NaN) - expected)).toBeLessThan(10);
    }
  });

  test('a large hole, a missing tile and a hole of zeros are not used', () => {
    expect(terrainElevation(way, changed(50, 150, NaN))).toBeUndefined();
    expect(terrainElevation(way, changed(50, 150, 0))).toBeUndefined();
    const [first, ...others] = [...tiles].filter(([name]) => name.startsWith('13/2054'));
    expect(first && others.length).toBe(1);
    expect(terrainElevation(way, new Map(others))).toBeUndefined();
    expect(terrainElevation(way, new Map())).toBeUndefined();
  });

  test('nor is ground that rises far more than the received altitudes', () => {
    const received = (altitude: (i: number) => number) =>
      trackElevation(
        track(along(path, SPACING)),
        { elevation: ({ time }: { time?: number } & LatLon) => altitude((time ?? 0) / 1000) },
        Infinity,
      );
    // Two tunnels or bridges: nobody has climbed 312 m where the receiver says 20 m.
    const flat = received((i) => 300 + Math.min(i, 200) / 10);
    expect(flat?.gain).toBeCloseTo(20, 6);
    expect(terrainElevation(way, tiles, Infinity, flat)).toBeUndefined();
    // Without any change it is no altitude: some programs write 0.
    expect(
      terrainElevation(
        way,
        tiles,
        Infinity,
        received(() => 0),
      ),
    ).toBeDefined();
    const survey = surveyed(path);
    const real = received((i) => survey[i] ?? 0);
    expect(terrainElevation(way, tiles, Infinity, real)).toBeDefined();
  });
});
