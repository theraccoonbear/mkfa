import { readFileSync } from 'node:fs';
import geodesic from 'geographiclib-geodesic';
import type { LatLon } from '../src/index.ts';
import { readTerrainTile, type TerrainTile } from '../src/terrain/index.ts';
import type { Moment } from './flaky.ts';
import { START } from './track.ts';

// Made-up ways through Devil's Lake State Park, and what was recorded for them:
// the terrain tiles, and the heights by USGS 3DEP every 5 m (tools/terrain-record.ts).

/** Metres. */
export const SPACING = 5;

export interface GroundPath {
  readonly name: string;
  readonly corners: readonly (readonly [lat: number, lon: number])[];
}

/** The last one keeps to a height of 320 m on a slope of 30 to 40 degrees. */
export const GROUND_PATHS: readonly GroundPath[] = [
  {
    name: 'zigzag on the bluff',
    corners: Array.from({ length: 17 }, (_, i) => [
      Number((43.409 + i * 0.001).toFixed(3)),
      i % 2 === 0 ? -89.7275 : -89.7225,
    ]),
  },
  {
    name: 'along the west bluff',
    corners: [
      [43.408, -89.7465],
      [43.418, -89.745],
      [43.428, -89.7435],
      [43.434, -89.74],
    ],
  },
  {
    name: 'across the valley',
    corners: [
      [43.4235, -89.762],
      [43.4235, -89.7],
    ],
  },
  {
    name: 'valley floor',
    corners: [
      [43.4115, -89.728],
      [43.4095, -89.715],
      [43.4085, -89.702],
    ],
  },
  {
    name: 'low hills',
    corners: [
      [43.445, -89.76],
      [43.44, -89.735],
      [43.446, -89.7],
    ],
  },
  {
    name: 'on the lake',
    corners: [
      [43.4125, -89.7345],
      [43.4205, -89.7285],
      [43.4275, -89.7285],
    ],
  },
  {
    name: 'straight walk',
    corners: [
      [43.418, -89.745],
      [43.4368929, -89.7000733],
    ],
  },
  {
    name: 'level on a slope',
    corners: [
      [43.4175, -89.72694],
      [43.41771, -89.72687],
      [43.41792, -89.72693],
      [43.41808, -89.72707],
      [43.41828, -89.72695],
      [43.41848, -89.72704],
      [43.41869, -89.727],
      [43.41891, -89.72702],
      [43.41908, -89.72686],
      [43.41927, -89.7267],
      [43.41947, -89.72661],
      [43.41968, -89.72658],
      [43.4199, -89.72658],
      [43.42009, -89.72648],
      [43.42031, -89.72647],
      [43.42051, -89.72638],
      [43.42072, -89.72633],
      [43.42089, -89.72619],
      [43.42107, -89.72602],
      [43.42127, -89.72592],
      [43.42148, -89.72594],
      [43.42169, -89.72599],
      [43.42185, -89.7262],
      [43.42204, -89.72619],
      [43.42219, -89.72599],
      [43.42236, -89.72588],
      [43.42257, -89.7258],
      [43.42278, -89.72579],
      [43.42293, -89.72562],
      [43.42309, -89.72543],
      [43.4233, -89.72543],
      [43.4235, -89.72535],
      [43.42371, -89.72528],
      [43.42384, -89.7255],
      [43.42404, -89.72562],
      [43.42425, -89.72563],
      [43.42447, -89.72564],
      [43.42469, -89.72564],
      [43.4249, -89.72564],
      [43.42512, -89.72565],
      [43.42532, -89.72573],
      [43.42553, -89.72583],
      [43.42573, -89.72591],
      [43.42594, -89.726],
      [43.42613, -89.72613],
      [43.42634, -89.72623],
      [43.4265, -89.72641],
      [43.42671, -89.72641],
      [43.42693, -89.72641],
      [43.42711, -89.72655],
      [43.42733, -89.72658],
      [43.42748, -89.72639],
    ],
  },
];

const { WGS84 } = geodesic.Geodesic;

/** Places on the way, so many metres apart; the last one is where the way ends or just before. */
export function along({ corners }: GroundPath, spacing: number): LatLon[] {
  const places: LatLon[] = [];
  let next = 0;
  corners.slice(1).forEach(([lat, lon], i) => {
    const from = corners[i];
    if (!from) return;
    const line = WGS84.Inverse(from[0], from[1], lat, lon);
    const length = line.s12 ?? NaN;
    for (; next <= length; next += spacing) {
      const { lat2, lon2 } = WGS84.Direct(from[0], from[1], line.azi1 ?? NaN, next);
      places.push({ lat: lat2 as number, lon: lon2 as number });
    }
    next -= length;
  });
  return places;
}

const fixture = (name: string) => new URL(`fixtures/terrain/${name}`, import.meta.url);

/** All that are recorded. */
export const TILE_NAMES = ['13/2053/2996', '13/2053/2997', '13/2054/2996', '13/2054/2997'];
export const tileFile = (name: string) => fixture(`${name.replaceAll('/', '-')}.png`);
export const tilePng = (name: string): Uint8Array => readFileSync(tileFile(name));
export const recordedTiles = (): Map<string, TerrainTile> =>
  new Map(TILE_NAMES.map((name) => [name, readTerrainTile(tilePng(name))]));

export const heightsFile = fixture('3dep.json');
/** Metres above sea level by USGS 3DEP at the places of `along(path, SPACING)`. */
export function surveyed({ name }: GroundPath): readonly number[] {
  const heights = (JSON.parse(readFileSync(heightsFile, 'utf8')) as Record<string, number[]>)[name];
  if (!heights) throw new Error(`no heights are recorded for ${name}`);
  return heights;
}

/** Somebody who walks there at 1.25 m/s, second by second, on the ground by USGS 3DEP. */
export function walkOn(path: GroundPath): Moment[] {
  const heights = surveyed(path);
  const perSecond = 4;
  return along(path, SPACING / perSecond).flatMap(({ lat, lon }, i) => {
    const before = heights[Math.floor(i / perSecond)];
    const after = heights[Math.floor(i / perSecond) + 1];
    if (before === undefined || after === undefined) return [];
    const { s12 = NaN, azi1 = NaN } = WGS84.Inverse(START.lat, START.lon, lat, lon);
    const azimuth = (azi1 * Math.PI) / 180;
    return {
      east: s12 * Math.sin(azimuth),
      north: s12 * Math.cos(azimuth),
      altitude: before + ((after - before) * (i % perSecond)) / perSecond,
      ...{ resting: false, silent: false },
    };
  });
}
