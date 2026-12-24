import { isValidLatLon, type LatLon } from './latlon.ts';

/** One GPS fix. */
export interface Point extends LatLon {
  /** Unix time in milliseconds. */
  readonly time: number;
  /** Metres above the WGS84 ellipsoid, not above sea level: Geoid.elevation() converts it. */
  readonly altitude?: number;
  /** Horizontal accuracy radius in metres; smaller is better. */
  readonly accuracy?: number;
}

/**
 * The usable points in time order: those with an invalid position or time are
 * dropped, and of several with the same time the most accurate is kept (the
 * first of equals).
 */
export function orderedPoints(points: Iterable<Point>): Point[] {
  const ordered: Point[] = [];
  const usable = [...points].filter((p) => isValidLatLon(p) && Number.isFinite(p.time));
  for (const point of usable.sort((a, b) => a.time - b.time)) {
    const last = ordered.at(-1);
    if (last?.time !== point.time) ordered.push(point);
    else if ((point.accuracy ?? Infinity) < (last.accuracy ?? Infinity)) {
      ordered[ordered.length - 1] = point;
    }
  }
  return ordered;
}
