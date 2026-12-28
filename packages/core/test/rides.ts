import type { SegmentedFix } from '../src/index.ts';
import {
  everySecond,
  type Leg,
  type Moment,
  normal,
  random,
  type Random,
  type Rate,
  receive,
  type Sample,
  trial,
  type Trial,
  walkLegs,
} from './flaky.ts';

// Travel of any speed around a public landmark, for ADR-1168. The true speeds, distances and
// boundaries are those the legs are made of; the errors come from a seed.

/** Metres per second. */
export const MPH = 0.44704;

/** What the receiver says of the speed, for the fix with this number. */
export type Meter = (speed: number, i: number, next: Random) => number | undefined;
/** The true one with an error of 0.3 m/s. */
export const measured: Meter = (speed, _, next) => Math.max(0, speed + 0.3 * normal(next));
export const unmeasured: Meter = () => undefined;

export interface Travelled {
  readonly name: string;
  readonly legs: readonly Leg[];
  readonly flaw?: (samples: Sample[]) => void;
}

/** Gives the fixes of a trial the speeds of somebody who was there, second by second. */
export function withSpeeds(
  { fixes, truth }: Pick<Trial, 'fixes' | 'truth'>,
  moments: readonly Moment[],
  meter: Meter = measured,
  seed = 1,
): SegmentedFix[] {
  const next = random(seed * 31 + 17);
  const start = truth[0]?.time ?? 0;
  return fixes.map((fix, i) => {
    const second = Math.round(((truth[i]?.time ?? 0) - start) / 1000);
    const [a, b] = [moments[second], moments[second + 1] ?? moments[second]];
    const from = moments[second + 1] ? a : moments[second - 1];
    const speed = from && b ? Math.hypot(b.east - from.east, b.north - from.north) : 0;
    const said = meter(speed, i, next);
    return { ...fix, ...(said !== undefined && { speed: said }) };
  });
}

export function travel(
  { legs, flaw }: Pick<Travelled, 'legs' | 'flaw'>,
  { seed = 1, rate = everySecond as Rate, meter = measured } = {},
): Trial {
  const moments = walkLegs(legs);
  const samples = receive(moments, random(seed), rate);
  flaw?.(samples);
  const made = trial(moments, samples);
  return { ...made, fixes: withSpeeds(made, moments, meter, seed) };
}

const steady = (mph: number, minutes: number): Leg => ({
  seconds: minutes * 60,
  speed: mph * MPH,
});
const repeat = (count: number, legs: readonly Leg[]) =>
  Array.from({ length: count }, () => legs).flat();

export const FAST: readonly Travelled[] = [
  { name: 'drive at 30 mph', legs: [steady(30, 20)] },
  { name: 'drive at 50 mph', legs: [steady(50, 20)] },
  { name: 'drive at 70 mph', legs: [steady(70, 20)] },
  {
    name: 'stop-and-go',
    legs: repeat(20, [
      { seconds: 50, speed: 35 * MPH, turn: 10 },
      { seconds: 30, speed: 0 },
    ]),
  },
  {
    name: 'drive with stops of 90 s',
    legs: repeat(6, [steady(45, 3.5), { seconds: 90, speed: 0 }]),
  },
  {
    name: 'flight at 500 mph with gaps',
    legs: repeat(3, [steady(500, 6), { seconds: 240, speed: 500 * MPH, silent: true }]),
  },
  { name: 'bicycle at 14 mph', legs: [steady(14, 30)] },
  { name: 'bicycle at 15 mph', legs: [steady(15, 30)] },
  {
    name: 'bicycle at 8 to 22 mph',
    legs: repeat(12, [steady(8, 2), steady(15, 2), steady(22, 1)]),
  },
];

/** A flaw: slides away at so many metres per second for half of the seconds, and back; from these on. */
export const slides =
  (speed: number, seconds: number, starts: readonly number[]) => (samples: Sample[]) => {
    for (const sample of samples) {
      for (const start of starts) {
        const into = sample.second - start;
        if (into >= 0 && into < seconds) sample.east += speed * Math.min(into, seconds - into);
      }
    }
  };

export const LONG_WALK: readonly Leg[] = [{ seconds: 1800, speed: 1.4 }];
export const ON_FOOT: readonly Travelled[] = [
  { name: 'walk at 3 mph', legs: [steady(3, 30)] },
  { name: 'run at 8 mph', legs: [steady(8, 30)] },
  { name: 'run at 13 mph', legs: [steady(13, 30)] },
  { name: 'bicycle at 10 mph', legs: [steady(10, 30)] },
  {
    name: 'walk with a sprint',
    legs: [steady(3, 5), { seconds: 20, speed: 8 }, steady(3, 5)],
  },
  {
    // Out and back at 10 m/s by up to 1.2 km each.
    name: 'walk with three long slides',
    legs: LONG_WALK,
    flaw: slides(10, 240, [200, 800, 1400]),
  },
  {
    name: 'walk with bad positions all the way',
    legs: LONG_WALK,
    flaw: slides(12, 300, [0, 300, 600, 900, 1200, 1500]),
  },
];
