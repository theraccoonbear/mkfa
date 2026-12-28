import { describe, expect, test } from 'vitest';
import {
  EMPTY_TRACK,
  extendTrack,
  highestSpeed,
  judgeFixes,
  type SegmentedFix,
  type Travel,
  TravelFinder,
} from '../src/index.ts';
import { CASES, everySecond, type Leg, makeTrial, random, uneven, walkLegs } from './flaky.ts';
import {
  FAST,
  LONG_WALK,
  measured,
  type Meter,
  MPH,
  ON_FOOT,
  slides,
  travel,
  type Travelled,
  unmeasured,
  withSpeeds,
} from './rides.ts';
import { fix } from './track.ts';
import { makeWalk, PATHS, WOBBLES } from './wobble.ts';

function travelOf(fixes: Iterable<SegmentedFix>): Travel {
  const finder = new TravelFinder();
  finder.add(fixes);
  return finder.travel();
}
const ON_FOOT_ALONE: Travel = { fast: [], notOnFoot: false };
const everyTenSeconds = () => 10;
const each = (cases: readonly Travelled[]) => cases.map((one) => [one.name, one] as const);
const speedOf = (mph: number, seconds: number): Leg => ({ seconds, speed: mph * MPH });
const walk = (seconds: number): Leg => ({ seconds, speed: 1.4 });
const ride = (legs: readonly Leg[], meter: Meter = measured) =>
  travelOf(travel({ legs }, { meter }).fixes);

describe('not made on foot', () => {
  test.each(each(FAST))('%s', (_, one) => {
    for (let seed = 1; seed <= 5; seed++) {
      const { fast, notOnFoot } = travelOf(travel(one, { seed }).fixes);
      expect(notOnFoot).toBe(true);
      expect(fast).toHaveLength(1);
    }
  });

  test.each(['drive at 30 mph', 'drive at 70 mph', 'flight at 500 mph with gaps'])(
    'with a fix every 10 s: %s',
    (name) => {
      const one = FAST.find((ride) => ride.name === name) as Travelled;
      expect(travelOf(travel(one, { rate: everyTenSeconds }).fixes).notOnFoot).toBe(true);
    },
  );

  test('in two halves with a pause of an hour between', () => {
    const { fixes } = travel({ name: '', legs: [speedOf(50, 1200)] });
    const paused = fixes.map((one, i) =>
      i < 600 ? one : { ...one, segment: 2, time: one.time + 3_600_000 },
    );
    expect(travelOf(paused).notOnFoot).toBe(true);
  });
});

describe('made on foot, or slow enough for it', () => {
  test.each(each(ON_FOOT))('%s', (_, one) => {
    for (let seed = 1; seed <= 5; seed++) {
      expect(travelOf(travel(one, { seed }).fixes)).toEqual(ON_FOOT_ALONE);
    }
  });

  test.each(CASES.map((one) => [one.name, one] as const))('errors of ADR-1074: %s', (_, one) => {
    for (const rate of [everySecond, uneven]) {
      for (let seed = 1; seed <= 5; seed++) {
        const made = makeTrial(one, seed, rate);
        expect(travelOf(made.fixes)).toEqual(ON_FOOT_ALONE);
        expect(travelOf(withSpeeds(made, walkLegs(one.legs)))).toEqual(ON_FOOT_ALONE);
      }
    }
  });

  test.each(PATHS.map((path) => [path.name, path] as const))('path of ADR-1099: %s', (_, path) => {
    for (const wobble of WOBBLES) {
      expect(travelOf(makeWalk(path, wobble, 1).fixes)).toEqual(ON_FOOT_ALONE);
    }
  });
});

describe('the measured speed', () => {
  const drive = [speedOf(50, 1200)];

  test('that is missing takes at least 10 minutes without a break', () => {
    expect(ride(drive, unmeasured).notOnFoot).toBe(true);
    expect(ride([speedOf(50, 660)], unmeasured).notOnFoot).toBe(true);
    expect(ride([speedOf(50, 540)], unmeasured)).toEqual(ON_FOOT_ALONE);
  });

  // Slides that follow each other for the whole walk, the last ones for 5 minutes at 56 mph and
  // 5 minutes back.
  test.each(
    each([
      ...ON_FOOT,
      { name: 'huge slides', legs: LONG_WALK, flaw: slides(25, 600, [0, 600, 1200]) },
    ]),
  )('that is missing does not make a drive of: %s', (_, one) => {
    for (let seed = 1; seed <= 5; seed++) {
      expect(travelOf(travel(one, { seed, meter: unmeasured }).fixes)).toEqual(ON_FOOT_ALONE);
    }
  });

  test('that is missing leaves corners to a drive, but not stops', () => {
    const corners = [0, 90, -90, 90, 90, -90].map((turn) => ({ ...speedOf(50, 180), turn }));
    expect(ride(corners, unmeasured).notOnFoot).toBe(true);
    const stops = FAST.find(({ name }) => name === 'stop-and-go') as Travelled;
    expect(ride(stops.legs, unmeasured)).toEqual(ON_FOOT_ALONE);
  });

  test('that is always 0 leaves the recording to KFA', () => {
    expect(ride(drive, () => 0)).toEqual(ON_FOOT_ALONE);
  });

  test('that is there for half of the fixes is enough, and for a third is not', () => {
    const some =
      (every: number): Meter =>
      (speed, i, next) =>
        i % every === 0 ? measured(speed, i, next) : undefined;
    expect(ride(drive, some(2)).notOnFoot).toBe(true);
    expect(ride(drive, some(3))).toEqual(ON_FOOT_ALONE);
  });

  test('that is high while the positions stay is not enough', () => {
    expect(ride([walk(1200)], () => 25)).toEqual(ON_FOOT_ALONE);
  });
});

describe('both sides of a limit', () => {
  test('13 mph is on foot and 14 mph is not', () => {
    expect(ride([speedOf(13, 900)])).toEqual(ON_FOOT_ALONE);
    expect(ride([speedOf(14, 900)]).notOnFoot).toBe(true);
  });

  test('2 minutes', () => {
    expect(ride([walk(900), speedOf(40, 100), walk(900)]).fast).toHaveLength(0);
    expect(ride([walk(900), speedOf(40, 140), walk(900)]).fast).toHaveLength(1);
  });

  test('5 minutes of slower travel between', () => {
    const around = (seconds: number) => ride([speedOf(40, 600), walk(seconds), speedOf(40, 600)]);
    expect(around(280)).toMatchObject({ notOnFoot: true, fast: [{}] });
    expect(around(320)).toMatchObject({ notOnFoot: false, fast: [{}, {}] });
  });

  test.each([
    ['before', (seconds: number) => [walk(seconds), speedOf(40, 600)]],
    ['after', (seconds: number) => [speedOf(40, 600), walk(seconds)]],
  ])('5 minutes on foot %s', (_, legs) => {
    expect(ride(legs(280)).notOnFoot).toBe(true);
    expect(ride(legs(320)).notOnFoot).toBe(false);
  });

  const much = (legs: readonly Leg[]) => ride(legs).fast.map(({ muchTooFast }) => muchTooFast);
  test('45 mph', () => {
    expect(much([speedOf(44, 1200)])).toEqual([false]);
    expect(much([speedOf(46.5, 1200)])).toEqual([true]);
  });

  test('2 minutes at 45 mph without a break', () => {
    const bursts = (seconds: number) =>
      much([1, 2, 3, 4].flatMap(() => [speedOf(30, 120), speedOf(60, seconds)]));
    expect(bursts(80)).toEqual([false]);
    expect(bursts(180)).toEqual([true]);
  });
});

describe('a recording of both', () => {
  // The true boundaries are the seconds of the legs, with a fix each.
  test.each([
    ['hike, drive', [walk(3600), speedOf(40, 2700)], [[3600, 6299]]],
    ['drive, hike', [speedOf(40, 1200), walk(3600)], [[0, 1200]]],
    [
      'drive, hike, drive',
      [speedOf(40, 1200), walk(3600), speedOf(40, 1200)],
      [
        [0, 1200],
        [4800, 5999],
      ],
    ],
  ])('%s: each fast stretch is found within a minute', (_, legs, expected) => {
    const { fast, notOnFoot } = ride(legs);
    expect(notOnFoot).toBe(false);
    expect(fast).toHaveLength(expected.length);
    for (const [i, { from, to }] of fast.entries()) {
      const [start = NaN, end = NaN] = expected[i] ?? [];
      expect(Math.abs(from - start)).toBeLessThanOrEqual(60);
      expect(Math.abs(to - end)).toBeLessThanOrEqual(60);
    }
  });

  test('a jam of 10 minutes is not known to be none', () => {
    const jam = [speedOf(50, 900), speedOf(2, 600), speedOf(50, 900)];
    expect(ride(jam)).toMatchObject({ notOnFoot: false, fast: [{}, {}] });
  });
});

describe('fed in pieces it says the same as all at once', () => {
  const hikeAndDrive = { name: 'hike and drive', legs: [walk(1200), speedOf(40, 1200)] };
  test.each(each([...FAST, ...ON_FOOT, hikeAndDrive]))('%s', (_, one) => {
    const next = random(5);
    const { fixes } = travel(one, { rate: uneven });
    const finder = new TravelFinder();
    for (let from = 0; from < fixes.length;) {
      const to = from + 1 + Math.floor(next() * 200);
      finder.add(fixes.slice(from, to));
      // Asked in between, it must not disturb what follows.
      expect(finder.travel()).toEqual(travelOf(fixes.slice(0, to)));
      from = to;
    }
  });
});

test('fixes are only read, and what is not valid is passed over', () => {
  const { fixes } = travel({ name: '', legs: [speedOf(50, 600)] });
  const flawed = fixes.map((one, i) =>
    Object.freeze(
      i % 50 === 0
        ? { ...one, lat: NaN }
        : i % 50 === 1
          ? { ...one, speed: NaN }
          : i % 50 === 2
            ? { ...one, time: (fixes[i - 1] as SegmentedFix).time }
            : one,
    ),
  );
  expect(travelOf(flawed).notOnFoot).toBe(true);
  expect(travelOf([])).toEqual(ON_FOOT_ALONE);
  expect(travelOf(flawed.slice(0, 1))).toEqual(ON_FOOT_ALONE);
});

test('the judgement does not depend on the measured speed', () => {
  for (const one of CASES) {
    const made = makeTrial(one, 1, everySecond);
    expect(judgeFixes(withSpeeds(made, walkLegs(one.legs)))).toEqual(judgeFixes(made.fixes));
  }
});

describe('the highest speed', () => {
  const at = (seconds: number, speed?: number): SegmentedFix => ({
    ...fix(seconds, seconds * 20),
    segment: 1,
    ...(speed !== undefined && { speed }),
  });
  const highest = (speeds: readonly (number | undefined)[]) =>
    highestSpeed(
      extendTrack(
        EMPTY_TRACK,
        speeds.map((speed, i) => at(i, speed)),
      ),
    );

  test('is held for some time: a single wrong one does not count', () => {
    const speeds = Array.from({ length: 100 }, (_, i) => (i >= 40 && i < 60 ? 25 : 20));
    expect(highest(speeds)).toBe(25);
    expect(highest(speeds.map((speed, i) => (i === 80 ? 300 : speed)))).toBe(25);
  });

  test('is not known without measured speeds, or from less than 10 s', () => {
    expect(highest(new Array<undefined>(100).fill(undefined))).toBeUndefined();
    expect(highest(new Array<number>(10).fill(20))).toBeUndefined();
    expect(highest(new Array<number>(11).fill(20))).toBe(20);
  });
});
