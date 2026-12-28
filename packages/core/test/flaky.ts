import geodesic from 'geographiclib-geodesic';
import {
  applyJudgements,
  distance,
  elevationChange,
  type Judgement,
  judgeFixes,
  type LatLon,
  type Point,
  type SegmentedFix,
} from '../src/index.ts';
import { START, START_TIME } from './track.ts';

// True routes on foot from a public landmark, and a receiver that gets them
// wrong in the ways of #74. All chance comes from a seed.

export type Random = () => number;

/** mulberry32, https://gist.github.com/tommyettinger/46a874533244883189143505d203312c */
export function random(seed: number): Random {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const between = (next: Random, low: number, high: number) => low + next() * (high - low);
const whole = (next: Random, low: number, high: number) => Math.floor(between(next, low, high + 1));
export const normal = (next: Random) =>
  Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());

export interface Leg {
  readonly seconds: number;
  /** Metres per second; 0 is a rest. */
  readonly speed: number;
  /** Degrees by which the direction changes at its start. */
  readonly turn?: number;
  /** Metres climbed for each metre on the ground. */
  readonly slope?: number;
  /** No fixes arrive. */
  readonly silent?: boolean;
}

/** Where somebody really was at one second. */
export interface Moment {
  readonly east: number;
  readonly north: number;
  readonly altitude: number;
  readonly resting: boolean;
  readonly silent: boolean;
}

export function walkLegs(legs: readonly Leg[]): Moment[] {
  let [east, north, altitude, heading] = [0, 0, 250, 40];
  const moments: Moment[] = [];
  for (const { seconds, speed, turn = 0, slope = 0, silent = false } of legs) {
    heading += turn;
    for (let i = 0; i < seconds; i++) {
      moments.push({ east, north, altitude, resting: speed === 0, silent });
      // A path is never quite straight.
      const direction = ((heading + 15 * Math.sin(moments.length / 40)) * Math.PI) / 180;
      east += speed * Math.sin(direction);
      north += speed * Math.cos(direction);
      altitude += speed * slope;
    }
  }
  return moments;
}

export function place(east: number, north: number): LatLon {
  const azimuth = (Math.atan2(east, north) * 180) / Math.PI;
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(
    START.lat,
    START.lon,
    azimuth,
    Math.hypot(east, north),
  );
  return { lat: lat2 as number, lon: lon2 as number };
}

/** A fix as it is made up: the error is in metres to the east and north. */
export interface Sample {
  readonly second: number;
  readonly moment: Moment;
  east: number;
  north: number;
  altitude: number;
  /** Milliseconds after the start, as the receiver says. */
  time: number;
  accuracy: number;
}

/** Seconds from one fix to the next. */
export type Rate = (next: Random) => number;
export const everySecond: Rate = () => 1;
/** Like programs that store a fix after some metres: 1 to 8 s, now and then up to 30. */
export const uneven: Rate = (next) => (next() < 0.03 ? whole(next, 10, 30) : whole(next, 1, 8));
export const everyHalfMinute: Rate = () => 30;

/**
 * Fixes with the ordinary error of a phone, about 3 m. It changes so smoothly that
 * the distance of a walk is 1 to 2% too long, as with the phones of
 * tools/judge-rtk.ts.
 */
export function receive(moments: readonly Moment[], next: Random, rate: Rate): Sample[] {
  const samples: Sample[] = [];
  const noise = () => {
    let goal = normal(next);
    let value = goal;
    return () => {
      const keep = Math.exp(-1 / 60);
      goal = goal * keep + normal(next) * Math.sqrt(1 - keep * keep);
      value += (goal - value) / 15;
      return value;
    };
  };
  const [east, north, up] = [noise(), noise(), noise()];
  let due = 0;
  for (const [second, moment] of moments.entries()) {
    const error = { east: east() * 2.5, north: north() * 2.5, altitude: up() * 4 };
    if (second < due) continue;
    due = second + rate(next);
    if (moment.silent) continue;
    samples.push({ second, moment, ...error, time: second * 1000, accuracy: between(next, 3, 8) });
  }
  return samples;
}

export interface Trial {
  readonly fixes: readonly SegmentedFix[];
  readonly truth: readonly (Point & { readonly resting: boolean })[];
  /** Further than 15 m from the truth, or with a wrong time. */
  readonly wrong: readonly boolean[];
  readonly wrongAltitude: readonly boolean[];
  /** Metres and metres climbed of the true route. */
  readonly metres: number;
  readonly climb: number;
}

export function trial(moments: readonly Moment[], samples: readonly Sample[]): Trial {
  const at = ({ east, north, altitude }: Moment, second: number) => ({
    ...place(east, north),
    altitude,
    time: START_TIME + second * 1000,
  });
  let metres = 0;
  for (const [i, { east, north }] of moments.entries()) {
    const before = moments[i - 1];
    if (before) metres += Math.hypot(east - before.east, north - before.north);
  }
  return {
    fixes: samples.map(({ moment, east, north, altitude, time, accuracy }) => ({
      ...place(moment.east + east, moment.north + north),
      altitude: moment.altitude + altitude,
      time: START_TIME + time,
      accuracy,
      segment: 1,
    })),
    truth: samples.map(({ moment, second }) => ({
      ...at(moment, second),
      resting: moment.resting,
    })),
    wrong: samples.map(
      ({ east, north, time, second }) => Math.hypot(east, north) > 15 || time !== second * 1000,
    ),
    wrongAltitude: samples.map(({ altitude }) => Math.abs(altitude) > 20),
    metres,
    climb: elevationChange(moments.map((moment, i) => at(moment, i)))?.gain ?? 0,
  };
}

type Flaw = (samples: Sample[], next: Random) => void;

const HIKE: readonly Leg[] = [
  { seconds: 400, speed: 1.4, slope: 0.08 },
  { seconds: 300, speed: 1.1, turn: 50, slope: 0.15 },
  { seconds: 60, speed: 0 },
  { seconds: 400, speed: 1.5, turn: -80, slope: -0.1 },
  { seconds: 340, speed: 1.3, turn: 40, slope: 0.03 },
];
const RUN: readonly Leg[] = [
  { seconds: 500, speed: 3, slope: 0.02 },
  { seconds: 500, speed: 3.6, turn: 90, slope: -0.02 },
  { seconds: 500, speed: 2.8, turn: 80, slope: 0.03 },
];
const SWITCHBACKS: readonly Leg[] = Array.from({ length: 24 }, (_, i) => ({
  seconds: 50,
  speed: 0.8,
  turn: i % 2 === 0 ? 165 : -165,
  slope: 0.2,
}));

const shift = (sample: Sample | undefined, east: number, north: number) => {
  if (!sample) return;
  sample.east += east;
  sample.north += north;
};
/** Calls `put` at `count` places that are well apart and away from the ends. */
const places = (samples: Sample[], next: Random, count: number, put: (at: number) => void) => {
  const part = samples.length / (count + 1);
  for (let i = 1; i <= count; i++) put(Math.floor(part * (i + between(next, -0.25, 0.25))));
};
const direction = (next: Random) => {
  const angle = next() * 2 * Math.PI;
  return [Math.cos(angle), Math.sin(angle)] as const;
};

const group =
  (count: number, low: number, high: number, sizes: readonly [number, number]): Flaw =>
  (samples, next) =>
    places(samples, next, count, (at) => {
      const [x, y] = direction(next);
      const far = between(next, low, high);
      const size = whole(next, ...sizes);
      for (let i = at; i < at + size; i++) shift(samples[i], x * far, y * far);
    });

/** Away at a steady speed, then back in steps that get shorter: 76, 71, 60, 47, ... m/s. */
const slideAndCatchUp: Flaw = (samples, next) =>
  places(samples, next, 3, (at) => {
    const [x, y] = direction(next);
    const speed = between(next, 4, 20);
    const start = samples[at]?.second ?? 0;
    const turn = start + whole(next, 12, 80);
    const back = between(next, 2, 5);
    for (const sample of samples.slice(at)) {
      const { second } = sample;
      const far =
        second <= turn
          ? (second - start) * speed
          : (turn - start) * speed * Math.exp(-(second - turn) / back);
      if (far < 1 && second > turn) break;
      shift(sample, x * far, y * far);
    }
  });

/** Away at a speed that a runner reaches, then faster than anybody, and back at once. */
const gatheringSlide: Flaw = (samples, next) =>
  places(samples, next, 2, (at) => {
    const [x, y] = direction(next);
    const start = samples[at]?.second ?? 0;
    const slow = whole(next, 40, 80);
    const fast = whole(next, 10, 30);
    const speeds = [between(next, 4, 5.5), between(next, 15, 50)] as const;
    for (const sample of samples.slice(at)) {
      const since = sample.second - start;
      if (since > slow + fast + 20) break;
      const far =
        Math.min(since, slow) * speeds[0] + Math.min(Math.max(since - slow, 0), fast) * speeds[1];
      shift(sample, x * far, y * far);
    }
  });

/** One leap after the other, with wrong fixes between them that creep. */
const leaps: Flaw = (samples, next) =>
  places(samples, next, 2, (at) => {
    let i = at;
    for (let leap = whole(next, 3, 5); leap > 0; leap--) {
      let [x, y] = direction(next);
      const far = between(next, 80, 900);
      [x, y] = [x * far, y * far];
      for (let left = whole(next, 1, 8); left > 0; left--, i++) {
        shift(samples[i], x, y);
        x *= 0.9;
        y *= 0.9;
      }
    }
  });

/** Slow enough for a walk: up to `far` metres aside and back. */
const drift =
  (count: number, far: number, seconds: number): Flaw =>
  (samples, next) =>
    places(samples, next, count, (at) => {
      const [x, y] = direction(next);
      const start = samples[at]?.second ?? 0;
      for (const sample of samples.slice(at)) {
        const share = (sample.second - start) / seconds;
        if (share >= 1) break;
        const off = far * Math.sin(Math.PI * share);
        shift(sample, x * off, y * off);
      }
    });

/** Under a roof: each fix 10 to 20 m off in a direction of its own, for 5 to 15 s. */
const scatter = (samples: Sample[], next: Random, at: number) => {
  const end = (samples[at]?.second ?? 0) + between(next, 5, 15);
  for (const sample of samples.slice(at)) {
    if (sample.second > end) break;
    const [x, y] = direction(next);
    const far = between(next, 10, 20);
    shift(sample, x * far, y * far);
    sample.altitude += normal(next) * 8;
  }
};

/** Begins up to 40 m off and comes nearer for about 10 s, in steps of any length. */
const settling: Flaw = (samples, next) => {
  const [x, y] = direction(next);
  const far = between(next, 15, 40);
  const settled = between(next, 7, 13);
  for (const sample of samples) {
    if (sample.second > settled) break;
    const left = (1 - sample.second / settled) * far;
    shift(sample, x * left + normal(next) * left * 0.3, y * left + normal(next) * left * 0.3);
    sample.altitude += normal(next) * left * 0.5;
  }
};

const wander: Flaw = (samples, next) => {
  let [x, y] = [0, 0];
  for (const sample of samples) {
    if (!sample.moment.resting) [x, y] = [x * 0.8, y * 0.8];
    else [x, y] = [x * 0.99 + normal(next) * 0.7, y * 0.99 + normal(next) * 0.7];
    shift(sample, x, y);
  }
};

export interface Case {
  readonly name: string;
  readonly legs: readonly Leg[];
  readonly flaw?: Flaw;
}

const OUT_AND_BACK: readonly Leg[] = [
  { seconds: 120, speed: 1.3, slope: 0.02 },
  { seconds: 120, speed: 1.3, turn: 170, slope: -0.02 },
];

const WITH_RESTS: readonly Leg[] = [
  { seconds: 400, speed: 1.4 },
  { seconds: 600, speed: 0 },
  { seconds: 400, speed: 1.4, turn: 60 },
];

export const CASES: readonly Case[] = [
  { name: 'clean walk', legs: HIKE },
  { name: 'clean run', legs: RUN },
  { name: 'clean switchbacks', legs: SWITCHBACKS },
  {
    name: 'walk, run, walk',
    legs: [
      { seconds: 500, speed: 1.4 },
      { seconds: 400, speed: 3.5, turn: 30 },
      { seconds: 500, speed: 1.4, turn: 30 },
    ],
  },
  {
    name: 'sprint of 15 s',
    legs: [
      { seconds: 500, speed: 1.4 },
      { seconds: 15, speed: 5, turn: 20 },
      { seconds: 500, speed: 1.4, turn: 20 },
    ],
  },
  {
    name: 'tunnel of 2 min',
    legs: [
      { seconds: 500, speed: 1.4 },
      { seconds: 120, speed: 1.4, silent: true },
      { seconds: 500, speed: 1.4 },
    ],
  },
  { name: 'single jumps', legs: HIKE, flaw: group(8, 50, 2000, [1, 1]) },
  { name: 'groups of 2 to 10', legs: HIKE, flaw: group(5, 50, 1000, [2, 10]) },
  { name: 'groups of 11 to 30', legs: HIKE, flaw: group(3, 50, 1000, [11, 30]) },
  { name: 'near groups, 20 to 50 m', legs: HIKE, flaw: group(4, 20, 50, [5, 20]) },
  {
    name: 'bad start',
    legs: HIKE,
    flaw(samples, next) {
      const [x, y] = direction(next);
      const far = between(next, 100, 3000);
      for (let i = whole(next, 1, 25); i >= 0; i--) shift(samples[i], x * far, y * far);
    },
  },
  {
    name: 'start under a roof',
    legs: OUT_AND_BACK,
    flaw: (samples, next) => scatter(samples, next, 0),
  },
  { name: 'settling start', legs: OUT_AND_BACK, flaw: settling },
  {
    name: 'through buildings',
    legs: HIKE,
    flaw: (samples, next) => places(samples, next, 4, (at) => scatter(samples, next, at)),
  },
  { name: 'slide, then catching up', legs: HIKE, flaw: slideAndCatchUp },
  { name: 'slide that gathers speed', legs: HIKE, flaw: gatheringSlide },
  { name: 'several leaps', legs: HIKE, flaw: leaps },
  { name: 'slide at 3 to 5 m/s', legs: HIKE, flaw: drift(3, 60, 45) },
  { name: 'slow slide', legs: HIKE, flaw: drift(3, 40, 120) },
  { name: 'drift at rest', legs: WITH_RESTS, flaw: wander },
  {
    name: 'altitude spikes',
    legs: HIKE,
    flaw: (samples, next) =>
      places(samples, next, 6, (at) => {
        const off = between(next, 30, 300) * (next() < 0.5 ? -1 : 1);
        for (let i = at + whole(next, 0, 9); i >= at; i--) {
          if (samples[i]) (samples[i] as Sample).altitude += off;
        }
      }),
  },
  {
    name: 'repeated times',
    legs: HIKE,
    flaw: (samples, next) =>
      places(samples, next, 10, (at) => {
        const [one, two] = [samples[at], samples[at + 1]];
        if (one && two) two.time = one.time;
      }),
  },
  {
    name: 'shifted times',
    legs: HIKE,
    flaw: (samples, next) =>
      places(samples, next, 6, (at) => {
        const off = whole(next, 20, 4000) * (next() < 0.5 ? -1000 : 1000);
        for (let i = at + whole(next, 0, 4); i >= at; i--) {
          if (samples[i]) (samples[i] as Sample).time += off;
        }
      }),
  },
];

/**
 * A walk whose positions slide 1.8 km to the east in 150 s and back, again and again from its
 * start, until the second `last` (#178).
 */
export const sliding = (seconds: number, last = Infinity, seed = 1): Trial =>
  makeTrial(
    {
      name: 'slides throughout',
      legs: [{ seconds, speed: 1.4 }],
      flaw(samples) {
        for (const sample of samples) {
          const into = sample.second % 300;
          if (sample.second < last) sample.east += 12 * Math.min(into, 300 - into);
        }
      },
    },
    seed,
    everySecond,
  );

export function makeTrial({ legs, flaw }: Case, seed: number, rate: Rate): Trial {
  const next = random(seed);
  const moments = walkLegs(legs);
  const samples = receive(moments, next, rate);
  flaw?.(samples, next);
  return trial(moments, samples);
}

export type Method = (fixes: readonly SegmentedFix[]) => Judgement[];

const LIMIT = 8 * 0.44704;
const reachable = (a: Point, b: Point) => distance(a, b) <= (LIMIT * (b.time - a.time)) / 1000 + 5;
const only = (fixes: readonly SegmentedFix[], kept: ReadonlySet<number>): Judgement[] =>
  fixes.map((_, i) => ({ verdict: kept.has(i) ? 'kept' : 'leftOut' }));

/** Keeps what can be reached at 8 mph from the last one kept. */
export const forward: Method = (fixes) => {
  const kept = new Set<number>();
  let last: SegmentedFix | undefined;
  for (const [i, fix] of fixes.entries()) {
    if (last && !reachable(last, fix)) continue;
    kept.add(i);
    last = fix;
  }
  return only(fixes, kept);
};

/** Keeps the longest chain in which each can be reached at 8 mph from the one before. */
export const hindsight: Method = (fixes) => {
  const length: number[] = [];
  const before: number[] = [];
  let end = -1;
  for (const [i, fix] of fixes.entries()) {
    let [longest, from] = [0, -1];
    for (let j = 0; j < i; j++) {
      const candidate = length[j] as number;
      if (candidate > longest && reachable(fixes[j] as SegmentedFix, fix)) {
        [longest, from] = [candidate, j];
      }
    }
    length.push(longest + 1);
    before.push(from);
    if (longest + 1 > (length[end] ?? 0)) end = i;
  }
  const kept = new Set<number>();
  for (let i = end; i >= 0; i = before[i] as number) kept.add(i);
  return only(fixes, kept);
};

export const untouched: Method = (fixes) => fixes.map(() => ({ verdict: 'kept' }));
export const judged: Method = (fixes) => judgeFixes(fixes);

/** Metres along points that are connected, whatever the time between them. */
export function length(points: readonly SegmentedFix[]): number {
  let metres = 0;
  for (const [i, to] of points.entries()) {
    const from = points[i - 1];
    if (from?.segment === to.segment) metres += distance(from, to);
  }
  return metres;
}

export interface Score {
  /** Root mean square distance from the truth of the positions in use, metres. */
  readonly error: number;
  /** Share by which the distance is off. */
  readonly distance: number;
  /** Metres by which the climb is off. */
  readonly climb: number;
  /** Share of the wrong fixes, or altitudes, that are not used as they are. */
  readonly caught: number;
  /** Share of the good fixes that are left out or moved, rests apart. */
  readonly touched: number;
}

export function score(
  { fixes, truth, wrong, wrongAltitude, metres, climb }: Trial,
  method: Method,
): Score {
  const judgements = method(fixes);
  const route = applyJudgements(fixes, judgements);
  let [squares, used, bad, caught, good, touched] = [0, 0, 0, 0, 0, 0];
  for (const [i, { verdict, position, reason, altitude }] of judgements.entries()) {
    const real = truth[i] as Trial['truth'][number];
    if (verdict !== 'leftOut') {
      squares += distance(position ?? (fixes[i] as SegmentedFix), real) ** 2;
      used++;
    }
    if (wrongAltitude[i]) {
      bad++;
      if (altitude !== undefined || verdict === 'leftOut') caught++;
    }
    if (wrong[i]) {
      bad++;
      if (verdict !== 'kept') caught++;
    } else if (!wrongAltitude[i]) {
      good++;
      if (verdict !== 'kept' && !(reason === 'rest' && real.resting)) touched++;
    }
  }
  return {
    error: Math.sqrt(squares / used),
    distance: (length(route) - metres) / metres,
    climb: (elevationChange(route)?.gain ?? 0) - climb,
    caught: bad > 0 ? caught / bad : NaN,
    touched: touched / good,
  };
}

/** Each figure over several seeds: the mean, of distance and climb the mean of the amounts. */
export function meanScore(one: Case, rate: Rate, method: Method, first = 1, seeds = 20): Score {
  const scores = Array.from({ length: seeds }, (_, seed) =>
    score(makeTrial(one, first + seed, rate), method),
  );
  const mean = (figure: (score: Score) => number) => {
    const known = scores.map(figure).filter((value) => !Number.isNaN(value));
    return known.reduce((sum, value) => sum + value, 0) / known.length;
  };
  return {
    error: mean(({ error }) => error),
    distance: mean(({ distance: off }) => Math.abs(off)),
    climb: mean(({ climb }) => Math.abs(climb)),
    caught: mean(({ caught }) => caught),
    touched: mean(({ touched }) => touched),
  };
}
