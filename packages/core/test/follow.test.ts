import { describe, expect, test } from 'vitest';
import {
  FollowedRoute,
  type LatLon,
  OFF_ROUTE,
  type Point,
  type Progress,
  RouteFollower,
} from '../src/index.ts';
import { CASES, everySecond, makeTrial } from './flaky.ts';
import { START_TIME } from './track.ts';
import {
  ACROSS,
  type Corner,
  EIGHT,
  judgedPoints,
  lengthOf,
  LOOP,
  OUT_AND_BACK,
  part,
  places,
  receivedOn,
  TWICE,
  walkThrough,
} from './ways.ts';
import { makeWalk, PATHS, WOBBLES, type Wobble } from './wobble.ts';

const wobble = (name: string) => WOBBLES.find((one) => one.name === name) as Wobble;
const routeOf = (corners: readonly Corner[]) => new FollowedRoute([places(corners)]);
/** Without any error, a position a second. */
const exact = (corners: readonly Corner[], speed?: number): Point[] =>
  places(walkThrough(corners, speed).map(({ east, north }) => [east, north])).map((place, i) => ({
    ...{ ...place, time: START_TIME + i * 1000 },
  }));
const follow = (route: FollowedRoute, points: readonly Point[]) => {
  const follower = new RouteFollower(route);
  return points.map((point) => {
    follower.add(point);
    return follower.progress() as Progress;
  });
};
/** Metres left after each second; none while away. */
const left = (all: readonly Progress[]) =>
  all.map((one) => (one.status === 'on' ? one.left : undefined));
const last = <T>(all: readonly T[]) => all.at(-1) as T;
const SPEED = 1.4;
/** From so many seconds on, the direction is known. */
const KNOWN = 60;

test('the length is that of the stretches, without the gaps between them', () => {
  expect(routeOf(ACROSS).length).toBeCloseTo(lengthOf(ACROSS), 1);
  const apart = [part(ACROSS, 0, 500), part(ACROSS, 700, 2000)].map(places);
  expect(new FollowedRoute(apart).length).toBeCloseTo(1800, 1);
});

describe('the distance left goes down with the way walked', () => {
  test.each([
    ['there and back', OUT_AND_BACK],
    ['a loop', LOOP],
    ['a loop twice', TWICE],
    ['a figure of eight', EIGHT],
    ['a route that ends elsewhere', ACROSS],
  ])('%s', (_, corners) => {
    const metres = lengthOf(corners);
    const all = left(follow(routeOf(corners), exact(corners)));
    for (const [second, is] of all.entries()) {
      expect(Math.abs((is ?? NaN) - (metres - second * SPEED))).toBeLessThan(5);
    }
    // The route and the walk with errors of their own, each with its own length.
    for (const [seed, name] of [
      [1, 'steady'],
      [2, 'wobbly'],
      [3, 'rough'],
    ] as const) {
      const route = new FollowedRoute([receivedOn(corners, wobble(name), 700 + seed)]);
      const offs = left(follow(route, receivedOn(corners, wobble(name), 800 + seed))).map(
        (is, second) => (is ?? NaN) - route.length * (1 - (second * SPEED) / metres),
      );
      expect(Math.max(...offs.map(Math.abs))).toBeLessThan(name === 'rough' ? 100 : 60);
    }
  });
});

test('a loop is walked twice when it is recorded once: the second round counts anew', () => {
  const all = left(follow(routeOf(LOOP), exact(TWICE)));
  expect(all[Math.round(1590 / SPEED)]).toBeLessThan(15);
  expect(Math.abs((all[Math.round(2400 / SPEED)] ?? NaN) - 800)).toBeLessThan(5);
  expect(last(all)).toBeLessThan(5);
});

describe('from the middle', () => {
  test('to the end of the route', () => {
    for (const corners of [ACROSS, OUT_AND_BACK, TWICE]) {
      const metres = lengthOf(corners);
      const all = left(follow(routeOf(corners), exact(part(corners, 500, metres))));
      for (const [second, is] of all.entries()) {
        expect(Math.abs((is ?? NaN) - (metres - 500 - second * SPEED))).toBeLessThan(5);
      }
    }
  });

  test('of a loop, until one is there again', () => {
    const all = left(
      follow(routeOf(LOOP), exact([...part(LOOP, 700, 1600), ...part(LOOP, 0, 700)])),
    );
    for (const [second, is] of all.entries()) {
      expect(Math.abs((is ?? NaN) - (1600 - second * SPEED))).toBeLessThan(5);
    }
  });
});

describe('against its direction', () => {
  test('a route that ends elsewhere counts to its start', () => {
    const all = follow(routeOf(ACROSS), exact([...ACROSS].reverse()));
    for (const [second, is] of all.entries()) {
      if (second < KNOWN) continue;
      expect(is).toMatchObject({ status: 'on', toStart: true });
      expect(Math.abs((left([is])[0] ?? NaN) - (2000 - second * SPEED))).toBeLessThan(5);
    }
  });

  test('a loop counts until one is there again', () => {
    const all = follow(routeOf(LOOP), exact([...LOOP].reverse()));
    for (const [second, is] of all.entries()) {
      if (second < KNOWN) continue;
      expect(is).toMatchObject({ status: 'on', toStart: false });
      expect(Math.abs((left([is])[0] ?? NaN) - (1600 - second * SPEED))).toBeLessThan(5);
    }
  });

  test('turning round on the way counts back, but a few steps back do not', () => {
    const back = follow(routeOf(ACROSS), exact([...part(ACROSS, 0, 700), ...part(ACROSS, 700, 0)]));
    expect(last(back)).toMatchObject({ status: 'on', toStart: true });
    expect(left(back).at(-1)).toBeLessThan(5);
    const steps = [...part(ACROSS, 0, 700), ...part(ACROSS, 700, 670), ...part(ACROSS, 670, 2000)];
    for (const one of follow(routeOf(ACROSS), exact(steps))) {
      expect(one).toMatchObject({ status: 'on', toStart: false });
    }
  });
});

describe('off the route', () => {
  /** 300 m out from a corner of the way and on to where it is met again. */
  const leaving = [...part(ACROSS, 0, 600), [600, 300] as const, [800, 300] as const];

  test('it is said after a while, with the distance, and ends on the route', () => {
    const points = exact([...leaving, ...part(ACROSS, 1100, 2000)]);
    const all = follow(routeOf(ACROSS), points);
    const away = all.findIndex(({ status }) => status === 'away');
    const outside = 600 / SPEED + OFF_ROUTE.metres / SPEED;
    expect(away).toBeGreaterThan(outside + OFF_ROUTE.ms / 1000 - 10);
    expect(away).toBeLessThan(outside + OFF_ROUTE.ms / 1000 + 10);
    const furthest = all[Math.round(900 / SPEED)];
    // The route runs 200 m further to the east, and 200 m to the north.
    expect(furthest).toMatchObject({ status: 'away' });
    expect((furthest as { metres: number }).metres).toBeGreaterThan(190);
    expect((furthest as { metres: number }).metres).toBeLessThan(210);
    // What was left out on the way is not counted as walked, nor as still to be walked.
    expect(last(all)).toMatchObject({ status: 'on', toStart: false });
    expect(left(all).at(-1)).toBeLessThan(5);
    const again = Math.round((600 + 300 + 200 + 300) / SPEED);
    expect(Math.abs((left(all)[again] ?? NaN) - (2000 - 1400))).toBeLessThan(10);
  });

  test('back at the same place it goes on from there, not from a later pass', () => {
    const detour: Corner[] = [
      ...part(TWICE, 0, 250),
      [250, -200],
      [300, -200],
      ...part(TWICE, 300, 3200),
    ];
    const all = left(follow(routeOf(TWICE), exact(detour)));
    expect(all).toContain(undefined);
    expect(Math.abs((all[Math.round((250 + 450 + 100) / SPEED)] ?? NaN) - 2800)).toBeLessThan(10);
    expect(last(all)).toBeLessThan(5);
  });

  test('before the route is reached, its distance is known', () => {
    const route = routeOf(ACROSS);
    const points = exact([[0, -500], ...ACROSS]);
    const [first] = follow(route, points);
    expect(first).toMatchObject({ status: 'away' });
    expect((first as { metres: number }).metres).toBeCloseTo(500, 0);
  });

  test('a short loss is not mentioned', () => {
    const points = exact(ACROSS).map((point, i) =>
      i >= 300 && i < 325 ? { ...point, lat: point.lat + 0.001 } : point,
    );
    for (const one of follow(routeOf(ACROSS), points)) expect(one.status).toBe('on');
  });

  test('nor what happens to the receiver on the route', () => {
    let [alarms, ms] = [0, 0];
    const count = (route: readonly LatLon[], points: readonly Point[]) => {
      const all = follow(new FollowedRoute([route]), points);
      alarms += all.filter(
        ({ status }, i) => status === 'away' && all[i - 1]?.status !== 'away',
      ).length;
      ms += last(points).time - (points[0] as Point).time;
    };
    for (const each of PATHS) {
      const path = { ...each, parts: () => each.parts(1) };
      for (const seed of [301, 302, 303]) {
        count(
          judgedPoints(makeWalk(path, wobble('rough'), seed + 100)),
          judgedPoints(makeWalk(path, wobble('rough'), seed)),
        );
      }
    }
    expect(ms / 3_600_000).toBeGreaterThan(5);
    expect(alarms).toBe(0);
    for (const one of CASES) {
      count(
        judgedPoints(makeTrial({ name: one.name, legs: one.legs }, 401, everySecond)),
        judgedPoints(makeTrial(one, 301, everySecond)),
      );
    }
    // Slides at the pace of a walker, which the judgement cannot find (ADR-1074).
    expect(alarms).toBeLessThanOrEqual(4);
  });
});

test('a later part that is near is not taken for this one', () => {
  // Legs of 400 m, 20 m apart.
  const legs = Array.from({ length: 6 }, (_, i): Corner[] => [
    [i % 2 === 0 ? 0 : 400, i * 20],
    [i % 2 === 0 ? 400 : 0, i * 20],
  ]).flat();
  const route = new FollowedRoute([receivedOn(legs, wobble('wobbly'), 21)]);
  const all = left(follow(route, receivedOn(legs, wobble('wobbly'), 22)));
  for (const [second, is] of all.entries()) {
    const expected = route.length * (1 - (second * SPEED) / lengthOf(legs));
    expect(Math.abs((is ?? NaN) - expected)).toBeLessThan(80);
  }
});

test('after a gap in the recording it goes on further along', () => {
  const points = exact(OUT_AND_BACK).filter((_, i) => i < 200 || i > 500);
  const all = left(follow(routeOf(OUT_AND_BACK), points));
  expect(Math.abs((all[201] ?? NaN) - (2000 - 502 * SPEED))).toBeLessThan(10);
  expect(last(all)).toBeLessThan(5);
});

test('a copy goes on alone', () => {
  const follower = new RouteFollower(routeOf(ACROSS));
  const points = exact(ACROSS);
  for (const point of points.slice(0, 500)) follower.add(point);
  const before = follower.progress();
  const copy = follower.clone();
  for (const point of points.slice(500)) copy.add(point);
  expect(follower.progress()).toEqual(before);
  expect(left([copy.progress() as Progress])[0]).toBeLessThan(5);
});

test('across the 180th meridian', () => {
  // Two kilometres along the equator: 0.0179662 degrees by the radius of WGS84.
  const at = (share: number) => {
    const lon = 179.991 + 0.0179662 * share;
    return { lat: 0, lon: lon > 180 ? lon - 360 : lon };
  };
  const route = new FollowedRoute([[at(0), at(0.4), at(0.6), at(1)]]);
  expect(route.length).toBeCloseTo(2000, 0);
  const all = left(
    follow(
      route,
      Array.from({ length: 1001 }, (_, i) => ({ ...at(i / 1000), time: i * 1000 })),
    ),
  );
  for (const [i, is] of all.entries())
    expect(Math.abs((is ?? NaN) - (2000 - 2 * i))).toBeLessThan(5);
});

test('without a route or a position there is no progress', () => {
  expect(new RouteFollower(routeOf(ACROSS)).progress()).toBeUndefined();
  const [point] = exact(ACROSS) as [Point];
  for (const stretches of [[], [[]]]) {
    const follower = new RouteFollower(new FollowedRoute(stretches));
    follower.add(point);
    expect(follower.progress()).toBeUndefined();
  }
  const single = new RouteFollower(new FollowedRoute([[point]]));
  single.add(point);
  expect(single.progress()).toEqual({ status: 'on', left: 0, toStart: false });
});
