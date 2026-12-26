import { ELEVATION_THRESHOLD, heightChange } from '../elevation.ts';
import { trackElevation, type TrackElevation } from '../profile.ts';
import type { Track } from '../track.ts';
import { terrainHeight, type TerrainTiles } from './tile.ts';

/** Metres a climb or descent must exceed to count on heights of the ground (ADR-1110). */
export const TERRAIN_THRESHOLD = 3;

/** Of all points, so many may lie where the tiles have no usable height. */
const MOST_UNKNOWN = 0.05;
/** Metres that the ground may rise from one point to the next, besides one for each metre between them. */
const HIGHEST_STEP = 50;
/** Climb by the ground, in metres and by how much of it by GPS, that is still believed. */
const MOST_BEYOND_GPS = 100;
const MOST_TIMES_GPS = 2;

/**
 * What the ground under a recording is like. Undefined when the tiles do not
 * fit the way, so that a wrong height is never taken for a climb. `byGps` is
 * what the received altitudes give, if there are any: they are too restless, so
 * the ground cannot rise much more.
 */
export function terrainElevation(
  track: Track,
  tiles: TerrainTiles,
  maxGap?: number,
  byGps?: TrackElevation,
): TrackElevation | undefined {
  const ground = { elevation: terrainHeight.bind(undefined, tiles) };
  const elevation = trackElevation(track, ground, maxGap, TERRAIN_THRESHOLD);
  if (!elevation) return undefined;
  const { lines } = elevation;
  const points = track.stretches.reduce((sum, { length }) => sum + length, 0);
  const known = lines.reduce((sum, { length }) => sum + length, 0);
  if (points - known > points * MOST_UNKNOWN) return undefined;
  const steps = lines.some((line) =>
    line.some((to, i) => {
      const from = line[i - 1];
      if (!from) return false;
      const rise = Math.abs(to.elevation - from.elevation);
      return rise > HIGHEST_STEP + to.distance - from.distance;
    }),
  );
  return steps || beyond(elevation, byGps) ? undefined : elevation;
}

function beyond({ lines }: TrackElevation, byGps: TrackElevation | undefined): boolean {
  // The same altitude everywhere is none: some programs write 0 for want of one.
  if (!byGps || byGps.partial || byGps.lowest.elevation === byGps.highest.elevation) return false;
  const gain = lines.reduce(
    (sum, line) =>
      sum +
      (heightChange(
        line.map(({ elevation }) => elevation),
        ELEVATION_THRESHOLD,
      )?.gain ?? 0),
    0,
  );
  return gain > MOST_BEYOND_GPS + MOST_TIMES_GPS * byGps.gain;
}
