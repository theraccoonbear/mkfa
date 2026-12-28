import { loadGeoid, trackElevation, trackStats } from '@mkfa/core';
import type { RouteStats, Track, TrackElevation } from '@mkfa/core';
import { terrainElevation, terrainTilesAt, type TerrainTile } from '@mkfa/core/terrain';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { maxGapOf } from '../record/read';
import { nextTask } from '../turns';
import { loadTerrain, MOST_TILES } from './terrainTiles';
import type { View } from './view';

/** So long the estimate by GPS is held back, since it is often several times too high. */
const PATIENCE_MS = 2000;
/** The time from one attempt to load the tiles to the next doubles from 2 s up to a minute. */
const pause = (failures: number) => Math.min(2000 * 2 ** failures, 60_000);

/**
 * Where the elevations are from: the ground under the route, or the receiver, while the heights of
 * the ground are `awaited` or because there are `none` that fit.
 */
export type Ground = 'used' | 'awaited' | 'none';

export interface Statistics {
  readonly stats: RouteStats;
  /** Null when nothing is known of it; missing until it is calculated. */
  readonly elevation?: TrackElevation | null;
  readonly ground?: Ground;
  readonly failed?: boolean;
}

/**
 * The statistics of a recording. They come after the map, each part in a task
 * of its own, so that a long recording holds nothing up for long (ADR-1041).
 * Elevations are those of the ground, once its heights are there (ADR-1110).
 */
export function useStatistics(shown: View | undefined): Statistics | undefined {
  const [found, setFound] = useState<{ of: View; statistics: Statistics }>();

  useEffect(() => {
    if (!shown) return;
    const leaving = new AbortController();
    void calculate(shown, (statistics) => setFound({ of: shown, statistics }), leaving.signal);
    return () => leaving.abort();
  }, [shown]);

  // Those of another view of the recording are not shown with this one.
  return found?.of === shown ? found?.statistics : undefined;
}

async function calculate(
  { recording, track }: View,
  show: (statistics: Statistics) => void,
  signal: AbortSignal,
): Promise<void> {
  await nextTask();
  if (signal.aborted) return;
  const stats = trackStats(track);
  show({ stats });
  await nextTask();
  const maxGap = maxGapOf(recording);
  const names = terrainTilesAt(track.stretches.flat());
  const tiles = new Map<string, TerrainTile>();
  const usable = names.size > 0 && names.size <= MOST_TILES;
  const loading = usable ? loadTerrain(names, tiles, signal) : Promise.resolve('never' as const);

  let byGps: Pick<Statistics, 'elevation' | 'failed'>;
  try {
    // The model of sea level is large: it is not loaded for nothing.
    const geoid = hasAltitude(track) ? await loadGeoid() : undefined;
    await nextTask();
    if (signal.aborted) return;
    byGps = { elevation: (geoid && trackElevation(track, geoid, maxGap)) ?? null };
  } catch {
    // The error is dropped: nothing about a recording belongs in a log.
    byGps = { failed: true };
  }

  const patience = setTimeout(() => show({ stats, ...byGps, ground: 'awaited' }), PATIENCE_MS);
  signal.addEventListener('abort', () => clearTimeout(patience));
  let outcome = await loading;
  for (let failures = 0; outcome === 'later' && !signal.aborted; failures++) {
    clearTimeout(patience);
    show({ stats, ...byGps, ground: 'awaited' });
    await rest(pause(failures), signal);
    if (!signal.aborted) outcome = await loadTerrain(names, tiles, signal);
  }
  clearTimeout(patience);
  await nextTask();
  if (signal.aborted) return;
  const elevation =
    outcome === 'loaded'
      ? terrainElevation(track, tiles, maxGap, byGps.elevation ?? undefined)
      : undefined;
  show(elevation ? { stats, elevation, ground: 'used' } : { stats, ...byGps, ground: 'none' });
}

/** Until the time is over or the app comes back to the front, but not while it is in the background. */
const rest = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const end = () => {
      clearTimeout(timer);
      subscription.remove();
      resolve();
    };
    const timer = setTimeout(() => {
      if (AppState.currentState !== 'background') end();
    }, ms);
    const subscription = AppState.addEventListener('change', (now) => {
      if (now === 'active') end();
    });
    signal.addEventListener('abort', end);
  });

const hasAltitude = ({ stretches }: Track) =>
  stretches.some((stretch) => stretch.some(({ altitude }) => Number.isFinite(altitude)));
