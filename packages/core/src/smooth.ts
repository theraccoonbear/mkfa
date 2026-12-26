import type { LatLon } from './latlon.ts';
import type { SegmentedPoint } from './track.ts';

// Takes the ordinary wobble of a few metres out of a judged route, which makes
// its distance and climb too large (ADR-1099): a weighted local fit (Hastie and
// Loader 1993), of a parabola in time for the position, which bends with the
// route, and of a line for the altitude.

/** Seconds within which fixes count most: the deviation of a normal distribution. */
const POSITION_WIDTH = 5;
const ALTITUDE_WIDTH = 10;
/** So many widths away, a fix counts no more. */
const CUT = 2.5;
/** Metres of accuracy that go with POSITION_WIDTH, and are assumed where none is given. */
const USUAL_ACCURACY = 4;
/** Position widths for a better accuracy and a worse one are in proportion, within these limits. */
const NARROWEST = 0.5;
const WIDEST = 1.5;
/** Metres; no fix is taken for better than this. */
const BEST_ACCURACY = 1;

/** Every number above, for JUDGEMENT_SETTINGS. */
export const SMOOTHING_SETTINGS: readonly number[] = [
  ...[POSITION_WIDTH, ALTITUDE_WIDTH, CUT, USUAL_ACCURACY, NARROWEST, WIDEST, BEST_ACCURACY],
];

/** Milliseconds within which others can count for a fix. */
const REACH = CUT * 1000 * Math.max(POSITION_WIDTH * WIDEST, ALTITUDE_WIDTH);

export interface RoutePoint {
  readonly point: SegmentedPoint;
  /** Its position is that of a rest, and stays. */
  readonly resting: boolean;
}

const accuracyOf = ({ accuracy }: SegmentedPoint) =>
  Math.max(accuracy !== undefined && accuracy > 0 ? accuracy : USUAL_ACCURACY, BEST_ACCURACY);

/** A longitude, or a difference of two, across the 180th meridian. */
const turned = (lon: number) => (Math.abs(lon) > 180 ? lon - Math.sign(lon) * 360 : lon);

/** Index of the first point that is at most `reach` milliseconds before the one at `index`. */
function firstWithin(points: readonly RoutePoint[], index: number, reach: number): number {
  const { time } = (points[index] as RoutePoint).point;
  let first = index;
  while (first > 0 && time - (points[first - 1] as RoutePoint).point.time <= reach) first--;
  return first;
}

// Both fits are by weighted least squares, and their value is taken at the time
// of the fix itself, from which times and values are counted. The sums are kept
// in plain variables, since Hermes has no compiler that would do it.

/** Position by a parabola in time, or by a line where there are too few fixes for one. */
function fitPosition(points: readonly RoutePoint[], index: number): LatLon {
  const { point } = points[index] as RoutePoint;
  const { time, lat, lon } = point;
  const share = accuracyOf(point) / USUAL_ACCURACY;
  const width = POSITION_WIDTH * 1000 * Math.min(Math.max(share, NARROWEST), WIDEST);
  let [n, t1, t2, t3, t4] = [0, 0, 0, 0, 0];
  let [north, north1, north2, east, east1, east2] = [0, 0, 0, 0, 0, 0];
  for (let i = firstWithin(points, index, CUT * width); i < points.length; i++) {
    const other = (points[i] as RoutePoint).point;
    const t = (other.time - time) / width;
    if (t > CUT) break;
    const accuracy = accuracyOf(other);
    const weight = Math.exp((-t * t) / 2) / (accuracy * accuracy);
    const wt = weight * t;
    const wtt = wt * t;
    n += weight;
    t1 += wt;
    t2 += wtt;
    t3 += wtt * t;
    t4 += wtt * t * t;
    const up = other.lat - lat;
    north += weight * up;
    north1 += wt * up;
    north2 += wtt * up;
    const right = turned(other.lon - lon);
    east += weight * right;
    east1 += wt * right;
    east2 += wtt * right;
  }
  const line = n * t2 - t1 * t1;
  // The only fix within reach keeps its place.
  if (!(line > 1e-9 * n * n)) return point;
  let [a, b, c, all] = [t2, -t1, 0, line];
  const p = t2 * t4 - t3 * t3;
  const q = t2 * t3 - t1 * t4;
  const r = t1 * t3 - t2 * t2;
  const parabola = n * p + t1 * q + t2 * r;
  if (parabola > 1e-6 * n * n * n) [a, b, c, all] = [p, q, r, parabola];
  return {
    lat: Math.min(90, Math.max(-90, lat + (a * north + b * north1 + c * north2) / all)),
    lon: turned(lon + (a * east + b * east1 + c * east2) / all),
  };
}

/** Altitude by a line in time. */
function fitAltitude(points: readonly RoutePoint[], index: number, altitude: number): number {
  const { time } = (points[index] as RoutePoint).point;
  const width = ALTITUDE_WIDTH * 1000;
  let [n, t1, t2, up, up1] = [0, 0, 0, 0, 0];
  for (let i = firstWithin(points, index, CUT * width); i < points.length; i++) {
    const other = (points[i] as RoutePoint).point;
    const t = (other.time - time) / width;
    if (t > CUT) break;
    if (other.altitude === undefined || !Number.isFinite(other.altitude)) continue;
    const weight = Math.exp((-t * t) / 2);
    const wt = weight * t;
    const rise = other.altitude - altitude;
    n += weight;
    t1 += wt;
    t2 += wt * t;
    up += weight * rise;
    up1 += wt * rise;
  }
  const line = n * t2 - t1 * t1;
  return line > 1e-9 * n * n ? altitude + (t2 * up - t1 * up1) / line : altitude;
}

function smoothed(points: readonly RoutePoint[], index: number): SegmentedPoint {
  const { point, resting } = points[index] as RoutePoint;
  const { lat, lon } = resting ? point : fitPosition(points, index);
  const { altitude } = point;
  if (altitude === undefined || !Number.isFinite(altitude)) return { ...point, lat, lon };
  return { ...point, lat, lon, altitude: fitAltitude(points, index, altitude) };
}

/**
 * Smooths the points of a judged route as they come, each segment alone. All
 * that `add` has returned, followed by `end()` of a clone, is the route so far.
 */
export class Smoother {
  /** Of one segment: first those that only count for others now, then those to be smoothed. */
  #points: RoutePoint[] = [];
  #next = 0;

  /** Those that become final: nothing that comes later is near enough to count. */
  add(points: Iterable<RoutePoint>): SegmentedPoint[] {
    const done: SegmentedPoint[] = [];
    for (const added of points) {
      const { time, segment } = added.point;
      if (this.#points.at(-1)?.point.segment !== segment) done.push(...this.end());
      this.#points.push(added);
      while (time - (this.#points[this.#next] as RoutePoint).point.time > REACH) {
        done.push(smoothed(this.#points, this.#next++));
      }
    }
    const next = this.#points[this.#next]?.point.time ?? 0;
    const first = this.#points.findIndex(({ point }) => next - point.time <= REACH);
    this.#next -= this.#points.splice(0, first).length;
    return done;
  }

  /** The rest; a new segment may follow. */
  end(): SegmentedPoint[] {
    const done: SegmentedPoint[] = [];
    while (this.#next < this.#points.length) done.push(smoothed(this.#points, this.#next++));
    this.#points = [];
    this.#next = 0;
    return done;
  }

  clone(): Smoother {
    const copy = new Smoother();
    copy.#points = this.#points.slice();
    copy.#next = this.#next;
    return copy;
  }
}
