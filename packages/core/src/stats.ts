import type { Point } from './point.ts';
import { REST_SPEED, segments, type Segment } from './segments.ts';
import type { Track } from './track.ts';

export const KILOMETRE = 1000;
/** The international mile in metres. */
export const MILE = 1609.344;

export interface RouteStats {
  /** Metres along the whole route. */
  readonly distance: number;
  /** Metres covered while moving. */
  readonly movingDistance: number;
  /** Seconds from the first point to the last. */
  readonly elapsedTime: number;
  /** Seconds spent moving. */
  readonly movingTime: number;
  /** Elapsed seconds per kilometre of `distance`. */
  readonly averagePace: number | undefined;
  /** Moving seconds per kilometre of `movingDistance`. */
  readonly movingPace: number | undefined;
}

export interface Split {
  /** Metres: the split length, or less for the final partial split. */
  readonly distance: number;
  /** Metres covered while moving. */
  readonly movingDistance: number;
  readonly elapsedTime: number;
  readonly movingTime: number;
}

/** Seconds per `unit` metres; undefined when no distance was covered. */
export function pace(seconds: number, metres: number, unit = KILOMETRE): number | undefined {
  return metres > 0 ? seconds / (metres / unit) : undefined;
}

/** Time, distance and pace; `restSpeed` is the metres per second at or below which one rests. */
export function routeStats(points: Iterable<Point>, restSpeed = REST_SPEED): RouteStats {
  return total(segments(points, restSpeed));
}

/** As routeStats, for a recording: neither distance nor time counts between its stretches (ADR-1041). */
export function trackStats(track: Track, restSpeed = REST_SPEED): RouteStats {
  return total(trackSegments(track, restSpeed));
}

function trackSegments({ stretches }: Track, restSpeed: number): Segment[] {
  return stretches.flatMap((stretch) => segments(stretch, restSpeed));
}

function total(route: readonly Segment[]): RouteStats {
  let distance = 0;
  let movingDistance = 0;
  let elapsedTime = 0;
  let movingTime = 0;
  for (const { metres, seconds, moving } of route) {
    distance += metres;
    elapsedTime += seconds;
    if (moving) {
      movingDistance += metres;
      movingTime += seconds;
    }
  }
  return {
    distance,
    movingDistance,
    elapsedTime,
    movingTime,
    averagePace: pace(elapsedTime, distance),
    movingPace: pace(movingTime, movingDistance),
  };
}

/**
 * The route cut every `length` metres. A cut inside a segment gets its time
 * from the distance covered in it. Whatever remains is a final partial split,
 * so the splits add up to the route.
 */
export function splits(
  points: Iterable<Point>,
  length = KILOMETRE,
  restSpeed = REST_SPEED,
): Split[] {
  return cut(segments(points, restSpeed), length);
}

/** As splits, for a recording: neither distance nor time counts between its stretches (ADR-1041). */
export function trackSplits(track: Track, length = KILOMETRE, restSpeed = REST_SPEED): Split[] {
  return cut(trackSegments(track, restSpeed), length);
}

function cut(route: readonly Segment[], length: number): Split[] {
  if (!(length > 0)) throw new RangeError('split length must be positive');
  const result: Split[] = [];
  let distance = 0;
  let movingDistance = 0;
  let elapsedTime = 0;
  let movingTime = 0;
  for (const { metres, seconds, moving } of route) {
    let left = metres;
    while (distance + left >= length) {
      const step = length - distance;
      const time = (step / metres) * seconds;
      result.push({
        distance: length,
        movingDistance: movingDistance + (moving ? step : 0),
        elapsedTime: elapsedTime + time,
        movingTime: movingTime + (moving ? time : 0),
      });
      left -= step;
      distance = movingDistance = elapsedTime = movingTime = 0;
    }
    const time = metres > 0 ? (left / metres) * seconds : seconds;
    distance += left;
    elapsedTime += time;
    if (moving) {
      movingDistance += left;
      movingTime += time;
    }
  }
  if (distance > 0 || elapsedTime > 0) {
    result.push({ distance, movingDistance, elapsedTime, movingTime });
  }
  return result;
}
