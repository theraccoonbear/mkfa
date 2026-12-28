import { describe, expect, test } from 'vitest';
import {
  distance,
  DividedRoute,
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  MAX_GAP_MS,
  type SegmentedFix,
  type SegmentedPoint,
  type Track,
  TravelFinder,
} from '../src/index.ts';
import { CASES, everySecond, type Leg, makeTrial, random, uneven, walkLegs } from './flaky.ts';
import { MPH, ON_FOOT, travel, unmeasured, withSpeeds } from './rides.ts';

const hike = (minutes: number): Leg => ({ seconds: minutes * 60, speed: 1.4 });
const drive = (minutes: number, mph = 40): Leg => ({ seconds: minutes * 60, speed: mph * MPH });
const trackOf = (points: readonly SegmentedPoint[]) => extendTrack(EMPTY_TRACK, points, Infinity);
const receivedOf = (fixes: readonly SegmentedFix[], maxGap = MAX_GAP_MS) =>
  extendTrack(EMPTY_TRACK, fixes, maxGap);
const everything = (route: JudgedRoute | DividedRoute, fixes: Iterable<SegmentedFix>) => {
  const [final, open] = [route.add(fixes), route.provisional()];
  return {
    points: [...final.points, ...open.points],
    leftOut: [...final.leftOut, ...open.leftOut],
    moved: [...final.moved, ...open.moved],
    unreliable: open.unreliable,
  };
};
function travelOf(fixes: Iterable<SegmentedFix>) {
  const finder = new TravelFinder();
  finder.add(fixes);
  return finder.travel();
}
function divide(fixes: readonly SegmentedFix[], maxGap?: number) {
  const { fast } = travelOf(fixes);
  const route = new DividedRoute(fast, maxGap);
  const all = everything(route, fixes);
  return { fast, ...all, track: trackOf(all.points), parts: route.parts };
}
const timesOf = ({ stretches }: Track) => stretches.flat().map(({ time }) => time);

/** The seconds at which each part of the made-up travel ends, and whether it was on foot. */
const MIXED: readonly [string, readonly Leg[]][] = [
  ['hike, drive', [hike(60), drive(45)]],
  ['drive, hike', [drive(20), hike(60)]],
  ['drive, hike, drive', [drive(20), hike(60), drive(20)]],
  ['hike, drive, hike', [hike(40), drive(20), hike(30)]],
  ['hike, slow bicycle', [hike(60), drive(30, 15)]],
];

describe.each(MIXED)('%s', (_, legs) => {
  test.each([1, 2, 3])('has the hikes and the rides that it was made of (seed %s)', (seed) => {
    const { fixes, truth } = travel({ legs }, { seed });
    const { parts, track, unreliable, fast } = divide(fixes);
    expect(parts.map(({ onFoot }) => onFoot)).toEqual(legs.map(({ speed }) => speed === 1.4));
    expect(unreliable).toBe(false);

    // Each boundary within a minute of the second at which the leg ends (#168).
    let second = 0;
    for (const [i, { seconds }] of legs.slice(0, -1).entries()) {
      second += seconds;
      const time = truth[second]?.time ?? NaN;
      for (const at of [parts[i]?.to, parts[i + 1]?.from]) {
        expect(Math.abs((at ?? NaN) - time)).toBeLessThanOrEqual(60_000);
      }
    }

    // The way on foot is that of the hikes alone. Up to a minute of a ride may be with it, at each
    // boundary, and KFA is held to 2 % (ADR-1099).
    const walked = legs.reduce((sum, leg) => sum + (leg.speed === 1.4 ? leg.seconds * 1.4 : 0), 0);
    expect(Math.abs(track.distance - walked)).toBeLessThan(0.02 * walked + 60 * (legs.length - 1));
    // Nothing of a ride is in it.
    const ridden = new Set(
      fast.flatMap(({ from, to }) => fixes.slice(from, to + 1).map(({ time }) => time)),
    );
    expect(timesOf(track).filter((time) => ridden.has(time))).toEqual([]);
  });

  test('has each part on foot as if it were a recording of its own', () => {
    const { fixes } = travel({ legs }, { seed: 4 });
    const { fast, points, leftOut, moved } = divide(fixes);
    const edges = [-1, ...fast.flatMap(({ from, to }) => [from, to]), fixes.length];
    const alone = [];
    for (let i = 0; i < edges.length; i += 2) {
      const some = fixes.slice((edges[i] ?? 0) + 1, edges[i + 1]);
      if (some.length > 0) alone.push(everything(new JudgedRoute(), some));
    }
    expect(
      trackOf(points).stretches.map((stretch) =>
        stretch.map(({ time, lat, lon }) => [time, lat, lon]),
      ),
    ).toEqual(
      alone.flatMap((one) =>
        trackOf(one.points).stretches.map((stretch) =>
          stretch.map(({ time, lat, lon }) => [time, lat, lon]),
        ),
      ),
    );
    expect(leftOut).toEqual(alone.flatMap((one) => one.leftOut));
    expect(moved).toEqual(alone.flatMap((one) => one.moved));
  });

  test('has the rides as received, with the steps that lead there', () => {
    const { fixes } = travel({ legs }, { seed: 5 });
    const { fast, parts } = divide(fixes);
    const rides = parts.filter(({ onFoot }) => !onFoot);
    expect(rides).toHaveLength(fast.length);
    for (const [i, { from, to }] of fast.entries()) {
      const some = fixes.slice(Math.max(0, from - 1), to + 2);
      expect(rides[i]?.received).toEqual(receivedOf(some));
      expect(rides[i]).toMatchObject({ from: some[0]?.time, to: some.at(-1)?.time });
      expect(rides[i]?.fixes).toBe(to + 1 - from);
    }
    // All parts together are the way as received.
    const sum = parts.reduce((metres, { received }) => metres + received.distance, 0);
    expect(sum).toBeCloseTo(receivedOf(fixes).distance, 6);
    expect(parts.reduce((count, part) => count + part.fixes, 0)).toBe(fixes.length);
  });

  test('fed in pieces is the same as all at once', () => {
    const next = random(7);
    const { fixes } = travel({ legs }, { rate: uneven });
    const flawed = fixes.map((one, i) => (i % 40 < 3 ? { ...one, lat: NaN } : one));
    for (const some of [fixes, flawed]) {
      const { fast, points, leftOut, moved, parts, unreliable } = divide(some);
      const route = new DividedRoute(fast);
      const pieces = {
        points: [] as SegmentedPoint[],
        leftOut: [] as unknown[],
        moved: [] as unknown[],
      };
      const take = (part: ReturnType<DividedRoute['add']>) => {
        pieces.points.push(...part.points);
        pieces.leftOut.push(...part.leftOut);
        pieces.moved.push(...part.moved);
      };
      for (let from = 0; from < some.length;) {
        const to = from + 1 + Math.floor(next() * 300);
        take(route.add(some.slice(from, to)));
        // Asked in between, it must not disturb what follows.
        route.provisional();
        from = to;
      }
      const open = route.provisional();
      take(open);
      expect(pieces).toEqual({ points, leftOut, moved });
      expect(open.unreliable).toBe(unreliable);
      // The same sums in another order.
      expect(route.parts.map((part) => ({ ...part, received: part.received.stretches }))).toEqual(
        parts.map((part) => ({ ...part, received: part.received.stretches })),
      );
    }
  });
});

describe('a short piece on foot at an end', () => {
  test.each([
    ['before a ride', [hike(4), drive(20), hike(40)], [false, true]],
    ['after a ride', [hike(40), drive(20), hike(4)], [true, false]],
    ['of more than 5 minutes', [hike(6), drive(20), hike(40)], [true, false, true]],
  ])('%s', (_, legs, expected) => {
    const { fixes } = travel({ legs });
    const { parts } = divide(fixes);
    expect(parts.map(({ onFoot }) => onFoot)).toEqual(expected);
  });
});

describe('a gap', () => {
  /** 60 minutes on foot and 20 of a drive, `seconds` later and 5 km away. */
  const gapped = (seconds: number, segment = 1) => {
    const { fixes } = travel({ legs: [hike(60), drive(20)] });
    return fixes.map((one, i) =>
      i < 3600
        ? one
        : { ...one, segment, time: one.time + (seconds - 1) * 1000, lat: one.lat + 0.045 },
    );
  };
  const steps = ({ stretches }: Track) =>
    stretches.flatMap((stretch) => stretch.slice(1).map((one, i) => [stretch[i], one] as const));

  test.each([
    ['of 16 s', gapped(16)],
    ['of 10 minutes', gapped(600)],
    ['of a pause', gapped(1, 2)],
  ])('%s between a hike and a ride is not connected', (_, fixes) => {
    const { parts, track } = divide(fixes);
    expect(parts.map(({ onFoot }) => onFoot)).toEqual([true, false]);
    for (const one of [track, ...parts.map(({ received }) => received)]) {
      for (const [a, b] of steps(one)) {
        expect((b?.time ?? NaN) - (a?.time ?? NaN)).toBeLessThanOrEqual(MAX_GAP_MS);
        expect(distance(a as SegmentedPoint, b as SegmentedPoint)).toBeLessThan(1000);
      }
    }
  });

  test('within a ride is not connected', () => {
    const legs = [hike(30), drive(10), { ...drive(5), silent: true }, drive(10)];
    const { parts } = divide(travel({ legs }).fixes);
    expect(parts.map(({ received }) => received.stretches.length)).toEqual([1, 2]);
  });
});

test('one part on foot with a reliable route is enough', () => {
  const { fixes } = travel({ legs: [hike(30), drive(20), hike(30)] });
  // Slides 1.8 km away in 150 s and back, again and again, with a low measured speed.
  const slide = (one: SegmentedFix, i: number) => ({
    ...one,
    lat: one.lat + (12 * Math.min(i % 300, 300 - (i % 300))) / 111_200,
  });
  const flawed = (first: boolean, last: boolean) =>
    fixes.map((one, i) => ((i < 1780 && first) || (i > 3020 && last) ? slide(one, i) : one));
  const said = (first: boolean, last: boolean) => {
    const { parts, unreliable } = divide(flawed(first, last));
    expect(parts.map(({ onFoot }) => onFoot)).toEqual([true, false, true]);
    return unreliable;
  };
  expect(said(false, false)).toBe(false);
  expect(said(true, false)).toBe(false);
  expect(said(false, true)).toBe(false);
  expect(said(true, true)).toBe(true);
});

describe('without a ride', () => {
  test.each([
    ...ON_FOOT.map((one) => [one.name, travel(one).fixes] as const),
    ...CASES.map((one) => {
      const made = makeTrial(one, 2, everySecond);
      return [one.name, withSpeeds(made, walkLegs(one.legs))] as const;
    }),
  ])('it is the judged route: %s', (_, fixes) => {
    const { fast, points, leftOut, moved, unreliable, parts } = divide(fixes);
    expect(fast).toEqual([]);
    expect({ points, leftOut, moved, unreliable }).toEqual(everything(new JudgedRoute(), fixes));
    expect(parts).toMatchObject([{ onFoot: true, from: -Infinity, to: Infinity }]);
  });

  test('and without fixes there is nothing', () => {
    expect(divide([])).toMatchObject({ points: [], parts: [], unreliable: false });
  });
});

test('no ride is claimed for 9 fast minutes without measured speeds', () => {
  // Too short to be told from a receiver that slides away.
  const { fixes } = travel({ legs: [hike(40), drive(9)] }, { meter: unmeasured });
  expect(travelOf(fixes)).toEqual({ fast: [], notOnFoot: false });
});
