import { orderedPoints, type Point } from './point.ts';

/** Metres a climb or descent must exceed to count, for altitude without a barometer (ADR-1002). */
export const ELEVATION_THRESHOLD = 10;

export interface ElevationChange {
  /** Metres climbed. */
  readonly gain: number;
  /** Metres descended, as a positive number. */
  readonly loss: number;
}

/**
 * Climb and descent between turning points. The direction turns only when the
 * altitude moves more than `threshold` metres back from its last extreme, so
 * smaller swings are ignored while a longer climb counts in full. Points
 * without altitude are skipped; undefined when no point has one.
 */
export function elevationChange(
  points: Iterable<Point>,
  threshold = ELEVATION_THRESHOLD,
): ElevationChange | undefined {
  return heightChange(
    orderedPoints(points)
      .map((p) => p.altitude)
      .filter((a): a is number => Number.isFinite(a)),
    threshold,
  );
}

/** The same for heights in the order they were passed. */
export function heightChange(
  heights: readonly number[],
  threshold = ELEVATION_THRESHOLD,
): ElevationChange | undefined {
  const [start] = heights;
  if (start === undefined) return undefined;

  let gain = 0;
  let loss = 0;
  let low = start;
  let high = start;
  let direction: 'up' | 'down' | undefined;
  for (const altitude of heights) {
    if (direction !== 'up' && altitude - low > threshold) {
      if (direction === 'down') loss += high - low;
      direction = 'up';
      high = altitude;
    } else if (direction !== 'down' && high - altitude > threshold) {
      if (direction === 'up') gain += high - low;
      direction = 'down';
      low = altitude;
    } else {
      if (direction !== 'up') low = Math.min(low, altitude);
      if (direction !== 'down') high = Math.max(high, altitude);
    }
  }
  if (direction === 'up') gain += high - low;
  if (direction === 'down') loss += high - low;
  return { gain, loss };
}
