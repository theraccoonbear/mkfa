import {
  areaOf,
  boxOf,
  countTiles,
  covers,
  estimate,
  extent,
  MAX_TILES,
  sample,
  type Box,
} from '../src/kept/area';

// Tiles of zoom 5 to 14, and once more those of zoom 6 for the raster source: counted with
// mercantile 1.2.1 (https://github.com/mapbox/mercantile), len(list(tiles(*box, zooms))).
const WALK: Box = [-89.8, 43.38, -89.68, 43.46];
const COUNTY: Box = [-90.3, 43.0, -89.0, 44.0];

test('counts the tiles that MapLibre loads', () => {
  expect(countTiles(WALK)).toBe(67);
  expect(countTiles(COUNTY)).toBe(5217);
  expect(countTiles(COUNTY)).toBeGreaterThan(MAX_TILES);
  // Only the vector tiles, without zoom 5 to 7: 67 less 1 + 1 + 1, and less the raster one.
  expect(countTiles(WALK, { map: { type: 'vector', minzoom: 8, maxzoom: 14 } })).toBe(63);
  expect(countTiles(WALK, { points: { type: 'geojson', data: '' } })).toBe(0);
});

test('an area is made of whole tiles and has no more of them than what is shown', () => {
  const area = areaOf(WALK) as Box;
  expect(area[0]).toBeLessThan(WALK[0]);
  expect(area[1]).toBeLessThan(WALK[1]);
  expect(area[2]).toBeGreaterThan(WALK[2]);
  expect(area[3]).toBeGreaterThan(WALK[3]);
  expect(countTiles(area)).toBe(67);
  expect(areaOf(area)).toEqual(area.map((edge) => expect.closeTo(edge, 9)));
  // mercantile.bounds(mercantile.tile(-89.745, 43.418, 14))
  const [west, south, east, north] = areaOf([-89.745, 43.418, -89.7449, 43.4181]) as Box;
  expect(west).toBeCloseTo(-89.7583, 3);
  expect(south).toBeCloseTo(43.40505, 3);
  expect(east).toBeCloseTo(-89.73633, 3);
  expect(north).toBeCloseTo(43.42101, 3);
});

test('there is no area across the edge of the world map', () => {
  expect(areaOf([179.9, 10, 180.1, 10.1])).toBeUndefined();
  expect(areaOf([-180.1, 10, -179.9, 10.1])).toBeUndefined();
});

test('the box of a view has its place in the middle', () => {
  const [west, south, east, north] = boxOf(
    { lat: 43.418, lon: -89.745, zoom: 14 },
    { width: 512, height: 512 },
  );
  // As wide and high as one tile.
  expect(east - west).toBeCloseTo(360 / 2 ** 14, 9);
  expect((west + east) / 2).toBeCloseTo(-89.745, 9);
  expect(north - south).toBeCloseTo(43.421008829947255 - 43.40504748787035, 5);
});

test('an area has a view when no tile of it is missing', () => {
  const area = areaOf(WALK) as Box;
  expect(covers(area, WALK, 13)).toBe(true);
  expect(covers(area, WALK, 17.5)).toBe(true);
  expect(covers(area, [-89.72, 43.42, -89.66, 43.44], 14)).toBe(false);
  // From further away the same tile reaches further.
  expect(covers(area, [-89.72, 43.42, -89.66, 43.44], 9)).toBe(true);
  expect(covers(area, WALK, 4.9)).toBe(false);
});

test('the sample is spread over the area, each tile once', () => {
  const tiles = sample(COUNTY);
  expect(tiles).toHaveLength(16);
  expect(new Set(tiles.map(String)).size).toBe(16);
  expect(sample([-89.745, 43.418, -89.7449, 43.4181])).toEqual([[4107, 5994]]);
});

test('the estimate grows with the tiles, and has the letters once', () => {
  const first = estimate(WALK, [4000, 6000], true);
  const second = estimate(WALK, [4000, 6000], false);
  expect(first - second).toBe(6_900_000);
  expect(estimate(WALK, [50_000], false)).toBeGreaterThan(second);
});

test('the size in metres', () => {
  // By GeographicLib 9.7 km along the parallel in the middle, and 8.9 km along the meridian.
  const { width, height } = extent(WALK);
  expect(width / 1000).toBeCloseTo(9.7, 1);
  expect(height / 1000).toBeCloseTo(8.9, 1);
});
