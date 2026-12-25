import { loadGeoid, trackElevation, trackStats } from '@mkfa/core';
import type { RouteStats, Track, TrackElevation } from '@mkfa/core';
import { useEffect, useState } from 'react';

export interface Statistics {
  readonly stats: RouteStats;
  /** Null when no fix has an altitude; missing until it is calculated. */
  readonly elevation?: TrackElevation | null;
  readonly failed?: boolean;
}

/**
 * The statistics of a recording. They come after the map, each part in a task
 * of its own, so that a long recording holds nothing up for long (ADR-1041).
 */
export function useStatistics(track: Track | undefined): Statistics | undefined {
  const [statistics, setStatistics] = useState<Statistics>();

  useEffect(() => {
    if (!track) return;
    let left = false;
    const calculate = async () => {
      await nextTask();
      if (left) return;
      const stats = trackStats(track);
      setStatistics({ stats });
      await nextTask();
      try {
        // The model of sea level is large: it is not loaded for nothing.
        const geoid = hasAltitude(track) ? await loadGeoid() : undefined;
        await nextTask();
        if (left) return;
        setStatistics({ stats, elevation: (geoid && trackElevation(track, geoid)) ?? null });
      } catch {
        // The error is dropped: nothing about a recording belongs in a log.
        if (!left) setStatistics({ stats, failed: true });
      }
    };
    void calculate();
    return () => {
      left = true;
    };
  }, [track]);

  return statistics;
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const hasAltitude = ({ stretches }: Track) =>
  stretches.some((stretch) => stretch.some(({ altitude }) => Number.isFinite(altitude)));
