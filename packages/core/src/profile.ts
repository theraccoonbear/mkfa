import { distance } from './distance.ts';
import { ELEVATION_THRESHOLD, heightChange } from './elevation.ts';
import type { Geoid } from './geoid.ts';
import { MAX_GAP_MS, type Track } from './track.ts';

export interface ProfilePoint {
  /** Metres along the recording. */
  readonly distance: number;
  /** Metres above sea level. */
  readonly elevation: number;
}

/** What is known of the elevation of a recording. */
export interface TrackElevation {
  /**
   * The profile. A line ends where a stretch does, and where the elevation is
   * missing for longer than a stretch may go without a fix.
   */
  readonly lines: readonly (readonly ProfilePoint[])[];
  readonly first: ProfilePoint;
  readonly last: ProfilePoint;
  readonly lowest: ProfilePoint;
  readonly highest: ProfilePoint;
  /** Metres climbed and descended within the stretches, by the rule of ADR-1002. */
  readonly gain: number;
  readonly loss: number;
  /** Whether the elevation is missing for a part of the stretches. */
  readonly partial: boolean;
}

/**
 * Undefined when nothing is known for any fix. `source` gives the elevation of
 * one: by its altitude, or of the ground there. `maxGap` is the one the track was made with.
 */
export function trackElevation(
  { stretches }: Track,
  source: Pick<Geoid, 'elevation'>,
  maxGap = MAX_GAP_MS,
  threshold = ELEVATION_THRESHOLD,
): TrackElevation | undefined {
  const lines: ProfilePoint[][] = [];
  let metres = 0;
  let gain = 0;
  let loss = 0;
  let partial = false;
  for (const stretch of stretches) {
    const heights: number[] = [];
    let line: ProfilePoint[] | undefined;
    let known = stretch[0]?.time ?? 0;
    let without = false;
    for (const [i, point] of stretch.entries()) {
      const before = stretch[i - 1];
      if (before) metres += distance(before, point);
      const elevation = source.elevation(point);
      if (elevation === undefined) {
        without = true;
        continue;
      }
      // Points next to each other are connected, however long that takes (ADR-1074).
      const missing = without && point.time - known > maxGap;
      without = false;
      partial ||= missing;
      if (!line || missing) lines.push((line = []));
      line.push({ distance: metres, elevation });
      heights.push(elevation);
      known = point.time;
    }
    partial ||= (stretch.at(-1)?.time ?? 0) - known > maxGap;
    const change = heightChange(heights, threshold);
    gain += change?.gain ?? 0;
    loss += change?.loss ?? 0;
  }

  const first = lines[0]?.[0];
  const last = lines.at(-1)?.at(-1);
  if (!first || !last) return undefined;
  let lowest = first;
  let highest = first;
  for (const line of lines) {
    for (const point of line) {
      if (point.elevation < lowest.elevation) lowest = point;
      if (point.elevation > highest.elevation) highest = point;
    }
  }
  return { lines, first, last, lowest, highest, gain, loss, partial };
}

export interface HeightRange {
  readonly low: number;
  readonly high: number;
}

/**
 * The lines in `count` columns of equal width over `length` metres, for
 * drawing. Each column holds the range of elevations a line passes through in
 * it, so that no summit is lost however many points there are. It holds several
 * where lines that do not meet share it, and none where nothing is known.
 */
export function profileColumns(
  lines: TrackElevation['lines'],
  length: number,
  count: number,
): HeightRange[][] {
  const columns = Array.from({ length: count }, (): HeightRange[] => []);
  const width = length / count;
  const columnOf = (at: number) => Math.min(count - 1, Math.floor(at / width));
  for (const line of lines) {
    const ranges = new Map<number, HeightRange>();
    const add = (column: number, height: number) => {
      const { low, high } = ranges.get(column) ?? { low: height, high: height };
      ranges.set(column, { low: Math.min(low, height), high: Math.max(high, height) });
    };
    line.forEach((to, i) => {
      const from = line[i - 1];
      const end = columnOf(to.distance);
      if (from) {
        const slope = (to.elevation - from.elevation) / (to.distance - from.distance);
        for (let column = columnOf(from.distance) + 1; column <= end; column++) {
          const border = from.elevation + slope * (column * width - from.distance);
          add(column - 1, border);
          add(column, border);
        }
      }
      add(end, to.elevation);
    });
    for (const [column, range] of ranges) {
      columns[column] = merged([...(columns[column] ?? []), range]);
    }
  }
  return columns;
}

/** From the lowest up, those that touch as one. */
function merged(ranges: HeightRange[]): HeightRange[] {
  const result: HeightRange[] = [];
  for (const range of ranges.sort((a, b) => a.low - b.low)) {
    const last = result.at(-1);
    if (last && range.low <= last.high) {
      result[result.length - 1] = { low: last.low, high: Math.max(last.high, range.high) };
    } else result.push(range);
  }
  return result;
}
