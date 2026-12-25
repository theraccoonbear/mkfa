import { distance } from './distance.ts';
import { isValidLatLon } from './latlon.ts';
import type { Point } from './point.ts';

/**
 * Fixes of a recording that are further apart in time are not connected
 * (ADR-1005). It equals the window of ADR-1002, so no speed is judged across it.
 */
export const MAX_GAP_MS = 15_000;

/** A recorded point. The recorder begins a new segment after a pause or an interruption. */
export interface SegmentedPoint extends Point {
  readonly segment: number;
}

/** A recording cut into the stretches that were recorded without a gap. */
export interface Track<P extends SegmentedPoint = SegmentedPoint> {
  readonly stretches: readonly (readonly P[])[];
  /** Metres along the stretches; nothing is counted between them. */
  readonly distance: number;
}

export const EMPTY_TRACK: Track<never> = { stretches: [], distance: 0 };

/**
 * The track with more points, given in the order they were recorded. Points more
 * than `maxGap` milliseconds apart are not connected; for a recording from a
 * file, whose sampling is unknown, it is Infinity (ADR-1042). A point
 * without a valid position, or with the time of the one before it, is skipped.
 * When the clock goes back a new stretch begins.
 */
export function extendTrack<P extends SegmentedPoint>(
  track: Track<P>,
  points: Iterable<P>,
  maxGap = MAX_GAP_MS,
): Track<P> {
  const stretches = track.stretches.slice(0, -1);
  let stretch = [...(track.stretches.at(-1) ?? [])];
  let metres = track.distance;
  for (const point of points) {
    if (!isValidLatLon(point) || !Number.isFinite(point.time)) continue;
    const last = stretch.at(-1);
    if (last) {
      const elapsed = point.time - last.time;
      if (point.segment === last.segment && elapsed === 0) continue;
      if (point.segment === last.segment && elapsed > 0 && elapsed <= maxGap) {
        metres += distance(last, point);
      } else {
        stretches.push(stretch);
        stretch = [];
      }
    }
    stretch.push(point);
  }
  if (stretch.length > 0) stretches.push(stretch);
  return { stretches, distance: metres };
}
