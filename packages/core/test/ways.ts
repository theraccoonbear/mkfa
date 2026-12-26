import { judgeFixes, type LatLon, type Point, smoothedRoute } from '../src/index.ts';
import { type Moment, place, type Trial } from './flaky.ts';
import { receiveOn, type Wobble } from './wobble.ts';

// Made-up routes for following (ADR-1119): lines through corners in metres to the
// east and north of a public landmark, so that their lengths are known.

export type Corner = readonly [east: number, north: number];

export const lengthOf = (corners: readonly Corner[]) =>
  corners.reduce((sum, [x, y], i) => {
    const [a, b] = corners[i - 1] ?? [x, y];
    return sum + Math.hypot(x - a, y - b);
  }, 0);

/** So many metres along the corners, from `from` to `to`; backwards when `to` is smaller. */
export function part(corners: readonly Corner[], from: number, to: number): Corner[] {
  if (to < from) return part(corners, to, from).reverse();
  const result: Corner[] = [];
  let along = 0;
  for (const [i, corner] of corners.entries()) {
    const before = corners[i - 1];
    if (!before) continue;
    const metres = Math.hypot(corner[0] - before[0], corner[1] - before[1]);
    const at = (distance: number): Corner => {
      const share = (distance - along) / metres;
      return [
        before[0] + (corner[0] - before[0]) * share,
        before[1] + (corner[1] - before[1]) * share,
      ];
    };
    if (from >= along && from < along + metres) result.push(at(from));
    if (along + metres > from && along + metres <= to) result.push(corner);
    if (to > along && to < along + metres) result.push(at(to));
    along += metres;
  }
  return result;
}

/** Where somebody is at each second who walks through the corners. */
export function walkThrough(corners: readonly Corner[], speed = 1.4): Moment[] {
  const metres = lengthOf(corners);
  const moments: Moment[] = [];
  let along = 0;
  let corner = 1;
  for (let due = 0; due <= metres; due += speed) {
    for (;;) {
      const [a, b] = [corners[corner - 1], corners[corner]];
      if (!a || !b) break;
      const leg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (due > along + leg && corner < corners.length - 1) {
        along += leg;
        corner++;
        continue;
      }
      const share = leg > 0 ? Math.min(1, (due - along) / leg) : 0;
      moments.push({
        ...{ east: a[0] + (b[0] - a[0]) * share, north: a[1] + (b[1] - a[1]) * share },
        ...{ altitude: 250, resting: false, silent: false },
      });
      break;
    }
  }
  return moments;
}

export const places = (corners: readonly Corner[]): LatLon[] =>
  corners.map(([x, y]) => place(x, y));

/** The points of a trial as the app has them: judged and smoothed. */
export const judgedPoints = ({ fixes }: Trial): readonly Point[] =>
  smoothedRoute(fixes, judgeFixes(fixes));

/** As a receiver with this wobble has it. */
export const receivedOn = (
  corners: readonly Corner[],
  wobble: Wobble,
  seed: number,
  speed?: number,
) => judgedPoints(receiveOn(walkThrough(corners, speed), wobble, seed));

/** One kilometre out and the same way back. */
export const OUT_AND_BACK: readonly Corner[] = [
  [0, 0],
  [600, 0],
  [600, 400],
  [600, 0],
  [0, 0],
];
/** 1600 m round a rectangle. */
export const LOOP: readonly Corner[] = [
  [0, 0],
  [500, 0],
  [500, 300],
  [0, 300],
  [0, 0],
];
export const TWICE: readonly Corner[] = [...LOOP, ...LOOP.slice(1)];
/** Two loops of 1200 m that meet at the start, which the route passes in the middle. */
export const EIGHT: readonly Corner[] = [
  ...([
    [0, 0],
    [300, 0],
    [300, 300],
    [0, 300],
    [0, 0],
  ] as const),
  ...([
    [-300, 0],
    [-300, -300],
    [0, -300],
    [0, 0],
  ] as const),
];
/** 2 km that end elsewhere. */
export const ACROSS: readonly Corner[] = [
  [0, 0],
  [800, 0],
  [800, 500],
  [1500, 500],
];
