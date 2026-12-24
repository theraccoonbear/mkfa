import { distance } from './distance.ts';
import { orderedPoints, type Point } from './point.ts';

/** Metres per second at or below which a segment is a rest: 1 km/h (ADR-1002). */
export const REST_SPEED = 1 / 3.6;

const HALF_WINDOW_MS = 7500;

/** The stretch between two consecutive points. */
export interface Segment {
  readonly metres: number;
  readonly seconds: number;
  readonly moving: boolean;
}

/** The segments of a route, each judged moving or resting by the rule in ADR-1002. */
export function segments(points: Iterable<Point>, restSpeed: number): Segment[] {
  const ordered = orderedPoints(points);
  const result: Segment[] = [];
  let first = 0;
  let last = 0;
  for (const [i, to] of ordered.entries()) {
    const from = ordered[i - 1];
    if (!from) continue;
    const middle = (from.time + to.time) / 2;
    while (timeAt(ordered, first) < middle - HALF_WINDOW_MS) first++;
    while (timeAt(ordered, last + 1) <= middle + HALF_WINDOW_MS) last++;
    const windowStart = ordered[Math.min(first, i - 1)] ?? from;
    const windowEnd = ordered[Math.max(last, i)] ?? to;
    result.push({
      metres: distance(from, to),
      seconds: secondsBetween(from, to),
      moving: speed(from, to) > restSpeed && speed(windowStart, windowEnd) > restSpeed,
    });
  }
  return result;
}

function timeAt(points: readonly Point[], index: number): number {
  return points[index]?.time ?? Infinity;
}

function secondsBetween(a: Point, b: Point): number {
  return (b.time - a.time) / 1000;
}

function speed(a: Point, b: Point): number {
  return distance(a, b) / secondsBetween(a, b);
}
