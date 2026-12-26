import {
  distance,
  applyJudgements,
  type Judgement,
  smoothedRoute,
  type SegmentedFix,
  type SegmentedPoint,
} from '../src/index.ts';
import { type Moment, normal, random, type Random, trial, type Trial } from './flaky.ts';

// True routes on foot and the ordinary wobble of a receiver, for ADR-1099. The
// errors are correlated in time: independent ones are easier to smooth away
// than those of a real receiver.

/** Seconds, metres per second, degrees turned in all on the way, metres climbed for each metre. */
type Part = readonly [seconds: number, speed: number, turn?: number, slope?: number];

export interface Path {
  readonly name: string;
  readonly parts: (seed: number) => readonly Part[];
}

const repeat = (count: number, parts: (i: number) => readonly Part[]) =>
  Array.from({ length: count }, (_, i) => parts(i)).flat();
const side = (i: number) => (i % 2 === 0 ? 1 : -1);

/** Those that the numbers of smooth.ts were chosen with. */
export const TUNING: readonly Path[] = [
  { name: 'straight', parts: () => [[900, 1.35, 0, 0.05]] },
  {
    name: 'bends',
    parts: () =>
      repeat(20, (i) => [
        [25, 1.3, 100 * side(i), 0.06],
        [20, 1.3, 0, -0.02],
      ]),
  },
  {
    name: 'switchbacks',
    parts: () =>
      repeat(16, (i) => [
        [48, 0.85, 0, 0.18],
        [4, 0.7, 165 * side(i), 0.1],
      ]),
  },
  {
    name: 'run',
    parts: () =>
      repeat(8, (i) => [
        [80, 3, 0, 0.02],
        [12, 2.8, i % 3 === 0 ? -90 : 90, -0.02],
      ]),
  },
  {
    name: 'short stops',
    parts: () =>
      repeat(6, () => [
        [110, 1.3, 30, 0.04],
        [40, 0],
        [60, 1.2, -60, -0.05],
      ]),
  },
];

/** Others, for the report. */
export const PATHS: readonly Path[] = [
  {
    name: 'straight walk',
    parts: () => [
      [400, 1.2, 0, 0.08],
      [500, 1.5, 8, -0.06],
    ],
  },
  {
    name: 'winding trail',
    parts(seed) {
      const next = random(seed * 77 + 5);
      return repeat(90, () => [
        [
          4 + Math.floor(next() * 14),
          1.2 * (0.85 + 0.3 * next()),
          (next() - 0.5) * 160,
          (next() - 0.45) * 0.2,
        ],
      ]);
    },
  },
  {
    name: 'street corners',
    parts: () =>
      repeat(14, (i) => [
        [60 + 5 * (i % 4), 1.4, 0, 0.01],
        [1, 1.2, i % 3 === 0 ? -90 : 90],
      ]),
  },
  {
    name: 'short switchbacks',
    parts: () =>
      repeat(24, (i) => [
        [32, 0.8, 0, 0.2],
        [3, 0.6, 170 * side(i), 0.1],
      ]),
  },
  {
    name: 'walk and run',
    parts: () =>
      repeat(4, () => [
        [150, 1.4, 40, 0.03],
        [100, 3.2, -70, -0.02],
        [20, 4.2, 20],
      ]),
  },
  {
    name: 'running bends',
    parts: () =>
      repeat(24, (i) => [
        [14, 3.1, 110 * side(i), 0.03],
        [15, 3.1, 0, -0.03],
      ]),
  },
  {
    name: 'walk with rests',
    parts: () =>
      repeat(3, () => [
        [220, 1.3, 60, 0.08],
        [120, 0],
        [160, 1.1, -90, -0.05],
        [25, 0],
      ]),
  },
  {
    name: 'hills of 25 m',
    parts: () => repeat(8, (i) => [[190, 1.2, 30, 0.11 * side(i)]]),
  },
  { name: 'level hour', parts: () => [[3600, 1.3, 90]] },
];

/** Deviation in metres, seconds until it is another one, seconds over which it is evened out. */
type Error = readonly [deviation: number, lasting: number, even: number];
export interface Wobble {
  readonly name: string;
  readonly position: readonly Error[];
  readonly altitude: readonly Error[];
  readonly accuracy: number;
}

/**
 * `steady` changes from one second to the next like the wobblier of the phones of
 * tools/judge-rtk.ts. `wobbly` and `rough` lie on both sides of a recording
 * from a third phone, by how much shorter it gets when fixes are left out.
 */
export const WOBBLES: readonly Wobble[] = [
  { name: 'none', position: [], altitude: [], accuracy: 3 },
  {
    name: 'steady',
    position: [
      [1.7, 60, 3],
      [0.35, 4, 0],
    ],
    altitude: [
      [1.6, 60, 3],
      [0.4, 4, 0],
    ],
    accuracy: 2.5,
  },
  {
    name: 'wobbly',
    position: [
      [3, 60, 5],
      [1.7, 8, 1.5],
    ],
    altitude: [
      [4, 90, 5],
      [1.5, 10, 1.5],
    ],
    accuracy: 5,
  },
  {
    name: 'rough',
    position: [
      [4.5, 45, 4],
      [3, 10, 1.5],
    ],
    altitude: [
      [7, 90, 5],
      [2.5, 10, 1.5],
    ],
    accuracy: 9,
  },
];

/** A Gauss-Markov process, evened out, with the deviation asked for. */
function process([deviation, lasting, even]: Error, next: Random): () => number {
  const keep = Math.exp(-1 / lasting);
  const take = even > 0 ? 1 - Math.exp(-1 / even) : 1;
  const rest = 1 - take;
  const share = Math.sqrt(
    (take * take * (1 + rest * keep)) / ((1 - rest * rest) * (1 - rest * keep)),
  );
  let goal = normal(next);
  let value = goal;
  const step = () => {
    goal = goal * keep + normal(next) * Math.sqrt(1 - keep * keep);
    value += (goal - value) * take;
    return (deviation * value) / share;
  };
  for (let i = 0; i < 30; i++) step();
  return step;
}

function follow(parts: readonly Part[]): Moment[] {
  let [east, north, altitude, heading] = [0, 0, 250, 40];
  const at = (resting: boolean) => ({ east, north, altitude, resting, silent: false });
  const moments: Moment[] = [at(false)];
  for (const [seconds, speed, turn = 0, slope = 0] of parts) {
    for (let i = 0; i < seconds; i++) {
      for (let tenth = 0; tenth < 10; tenth++) {
        heading += turn / seconds / 10;
        east += (speed / 10) * Math.sin((heading * Math.PI) / 180);
        north += (speed / 10) * Math.cos((heading * Math.PI) / 180);
      }
      altitude += speed * slope;
      moments.push(at(speed === 0));
    }
  }
  return moments;
}

/** A fix every `every` seconds. */
export const makeWalk = (path: Path, wobble: Wobble, seed: number, every = 1): Trial =>
  receiveOn(follow(path.parts(seed)), wobble, seed, every);

/** The same for somebody who was there, second by second. */
export function receiveOn(
  moments: readonly Moment[],
  wobble: Wobble,
  seed: number,
  every = 1,
): Trial {
  const next = random(seed * 1009 + 7);
  const sum = (errors: readonly Error[]) => {
    const all = errors.map((error) => process(error, next));
    return () => all.reduce((total, step) => total + step(), 0);
  };
  const [east, north, altitude] = [wobble.position, wobble.position, wobble.altitude].map(sum) as [
    () => number,
    () => number,
    () => number,
  ];
  const samples = moments.map((moment, second) => ({
    ...{ second, moment, east: east(), north: north(), altitude: altitude() },
    ...{ time: second * 1000, accuracy: wobble.accuracy * (0.8 + 0.4 * next()) },
  }));
  return trial(
    moments,
    samples.filter(({ second }) => second % every === 0),
  );
}

export type Smoothing = (
  fixes: readonly SegmentedFix[],
  judgements: readonly Judgement[],
) => readonly SegmentedPoint[];
export const notSmoothed: Smoothing = applyJudgements;
export const smooth: Smoothing = smoothedRoute;

/** Only a fix every 10 s, and the last one. */
export const thinned: Smoothing = (fixes, judgements) => {
  const route = notSmoothed(fixes, judgements);
  let due = -Infinity;
  return route.filter(({ time }, i) => {
    if (time < due && i < route.length - 1) return false;
    due = time + 10_000;
    return true;
  });
};

/** Changes latitude, longitude and altitude, each alone. */
const each =
  (change: (values: readonly number[], points: readonly SegmentedPoint[]) => number[]): Smoothing =>
  (fixes, judgements) => {
    const route = notSmoothed(fixes, judgements);
    const [lat, lon, altitude] = [
      change(
        route.map((point) => point.lat),
        route,
      ),
      change(
        route.map((point) => point.lon),
        route,
      ),
      change(
        route.map((point) => point.altitude ?? NaN),
        route,
      ),
    ] as const;
    return route.map((point, i) => ({
      ...point,
      ...{ lat: lat[i] as number, lon: lon[i] as number, altitude: altitude[i] as number },
    }));
  };

/** The mean weighted by a normal distribution of 10 s, as Schuessler and Axhausen have it. */
export const mean10: Smoothing = each((values, points) => {
  let start = 0;
  return points.map(({ time }) => {
    let [total, weights] = [0, 0];
    while ((points[start] as SegmentedPoint).time < time - 40_000) start++;
    for (let i = start; i < points.length; i++) {
      const t = ((points[i] as SegmentedPoint).time - time) / 10_000;
      if (t > 4) break;
      const weight = Math.exp((-t * t) / 2);
      total += weight * (values[i] as number);
      weights += weight;
    }
    return total / weights;
  });
});

/** Metres squared per second cubed by which the speed wanders, chosen with TUNING. */
const WANDER = 0.2;
/**
 * A Kalman filter for steady motion, and the smoother of Rauch, Tung and
 * Striebel back again; the error of a fix is its accuracy, or 3 m.
 */
export const kalman: Smoothing = each((values, points) => {
  // In units of the values: degrees of latitude and longitude, or metres.
  const unit = Math.max(...values.map(Math.abs)) > 180 ? 1 : 1 / 111_200;
  const first = values[0] as number;
  let [x, v] = [0, 0];
  let [xx, xv, vv] = [100, 0, 9];
  const steps = values.map((value, i) => {
    const point = points[i] as SegmentedPoint;
    const before = points[i - 1];
    const d = before ? (point.time - before.time) / 1000 : 0;
    const predicted = {
      ...{ d, x: x + d * v, v },
      xx: xx + 2 * d * xv + d * d * vv + (WANDER * d ** 3) / 3,
      xv: xv + d * vv + (WANDER * d * d) / 2,
      vv: vv + WANDER * d,
    };
    const spread = predicted.xx + (point.accuracy ?? 3) ** 2;
    const [k, l] = [predicted.xx / spread, predicted.xv / spread];
    const off = (value - first) / unit - predicted.x;
    [x, v] = [predicted.x + k * off, v + l * off];
    xx = (1 - k) * predicted.xx;
    xv = (1 - k) * predicted.xv;
    vv = predicted.vv - l * predicted.xv;
    return { predicted, x, v, xx, xv, vv };
  });
  const result: number[] = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const now = steps[i] as (typeof steps)[number];
    const after = steps[i + 1]?.predicted;
    if (after) {
      const { d } = after;
      const determinant = after.xx * after.vv - after.xv ** 2;
      const gain = (a: number, b: number) =>
        [
          (a * after.vv - b * after.xv) / determinant,
          (b * after.xx - a * after.xv) / determinant,
        ] as const;
      const [offX, offV] = [x - after.x, v - after.v];
      const [xByX, xByV] = gain(now.xx + d * now.xv, now.xv);
      const [vByX, vByV] = gain(now.xv + d * now.vv, now.vv);
      x = now.x + xByX * offX + xByV * offV;
      v = now.v + vByX * offX + vByV * offV;
    }
    result.push(first + x * unit);
  }
  return result.reverse();
});

/** Metres along the route of a trial, whatever the time between its points. */
export function lengthOf(points: readonly SegmentedPoint[]): number {
  return points.reduce((sum, to, i) => {
    const from = points[i - 1];
    return from?.segment === to.segment ? sum + distance(from, to) : sum;
  }, 0);
}
