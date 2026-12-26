/**
 * Prints how often a walker on the route is taken for one off it, how soon one who leaves it is
 * noticed, and how far off the distance left is, for ADR-1119:
 *
 *   scripts/dev.sh node packages/core/tools/follow-report.ts [--time]
 */
import { distance, FollowedRoute, type Point, RouteFollower } from '../src/index.ts';
import { CASES, everySecond, makeTrial, type Trial } from '../test/flaky.ts';
import {
  ACROSS,
  EIGHT,
  judgedPoints,
  LOOP,
  OUT_AND_BACK,
  receivedOn,
  TWICE,
  type Corner,
  walkThrough,
} from '../test/ways.ts';
import { makeWalk, PATHS, receiveOn, WOBBLES, type Wobble } from '../test/wobble.ts';

const METRES = [15, 20, 25, 30, 40, 50, 75];
const SECONDS = [0, 10, 20, 30, 60];
const SEEDS = 20;
const wobble = (name: string) => WOBBLES.find((one) => one.name === name) as Wobble;
const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

if (process.argv[2] === '--time') {
  time();
  process.exit();
}

interface Pair {
  readonly route: FollowedRoute;
  readonly points: readonly Point[];
}
const pairs = (make: (seed: number) => readonly Point[], other = make): Pair[] =>
  Array.from({ length: SEEDS }, (_, i) => ({
    route: new FollowedRoute([other(501 + i)]),
    points: make(101 + i),
  }));

/** How often it changes to "away", and the hours walked. */
function falseAlarms(all: readonly Pair[], off: { metres: number; ms: number }) {
  let [alarms, ms] = [0, 0];
  for (const { route, points } of all) {
    const follower = new RouteFollower(route, off);
    let away = false;
    for (const point of points) {
      follower.add(point);
      const now = follower.progress()?.status === 'away';
      if (now && !away) alarms++;
      away = now;
    }
    ms += (points.at(-1) as Point).time - (points[0] as Point).time;
  }
  return { alarms, hours: ms / 3_600_000 };
}

const thin = (points: readonly Point[], every: number) =>
  points.filter((_, i) => i % every === 0 || i === points.length - 1);
/** Some paths depend on the seed, and both have to be on the same one. */
const walks = (name: string, every = 1) =>
  PATHS.flatMap((path) => {
    const same = { ...path, parts: () => path.parts(1) };
    return pairs(
      (seed) => judgedPoints(makeWalk(same, wobble(name), seed)),
      (seed) => thin(judgedPoints(makeWalk(same, wobble(name), seed)), every),
    );
  });
const groups: readonly (readonly [string, readonly Pair[]])[] = [
  ['steady', walks('steady')],
  ['wobbly', walks('wobbly')],
  ['rough', walks('rough')],
  ['rough, route with a point every 30 s', walks('rough', 30)],
  [
    'errors of ADR-1074',
    CASES.flatMap((one) =>
      pairs(
        (seed) => judgedPoints(makeTrial(one, seed, everySecond)),
        (seed) => judgedPoints(makeTrial({ name: one.name, legs: one.legs }, seed, everySecond)),
      ),
    ),
  ],
];
console.log('Taken for off the route while on it, times an hour\n');
for (const [name, all] of groups) {
  console.log(
    `\n${name}, ${falseAlarms(all, { metres: 40, ms: 30_000 }).hours.toFixed(0)} hours\n`,
  );
  console.log(
    `| | ${SECONDS.map((s) => `${s} s`).join(' | ')} |\n|---|${SECONDS.map(() => '---|').join('')}`,
  );
  for (const metres of METRES) {
    const cells = SECONDS.map((s) => {
      const { alarms, hours } = falseAlarms(all, { metres, ms: s * 1000 });
      return (alarms / hours).toFixed(2);
    });
    console.log(`| ${metres} m | ${cells.join(' | ')} |`);
  }
}

console.log('\nMetres walked from a turning that was missed until it is noticed, mean and most\n');
for (const degrees of [90, 45, 20]) {
  const angle = (degrees * Math.PI) / 180;
  const missed: readonly Corner[] = [
    [0, 0],
    [500, 0],
    [500 + 600 * Math.cos(angle), 600 * Math.sin(angle)],
  ];
  console.log(`\n${degrees} degrees\n`);
  console.log(
    `| | ${SECONDS.map((s) => `${s} s`).join(' | ')} |\n|---|${SECONDS.map(() => '---|').join('')}`,
  );
  for (const metres of METRES) {
    const cells = SECONDS.map((s) => {
      const found = Array.from({ length: SEEDS }, (_, i) => {
        const route = new FollowedRoute([
          receivedOn(
            [
              [0, 0],
              [1500, 0],
            ],
            wobble('wobbly'),
            501 + i,
          ),
        ]);
        const points = receivedOn(missed, wobble('wobbly'), 101 + i);
        const follower = new RouteFollower(route, { metres, ms: s * 1000 });
        const start = (points[0] as Point).time;
        for (const point of points) {
          follower.add(point);
          const walked = ((point.time - start) / 1000) * 1.4;
          if (walked > 500 && follower.progress()?.status === 'away') return walked - 500;
        }
        return Infinity;
      });
      return `${mean(found).toFixed(0)}, ${Math.max(...found).toFixed(0)}`;
    });
    console.log(`| ${metres} m | ${cells.join(' | ')} |`);
  }
}

console.log('\nDistance left, off by metres: mean and most\n');
console.log(
  `| Route | ${WOBBLES.map(({ name }) => name).join(' | ')} |\n|---|${WOBBLES.map(() => '---|').join('')}`,
);
const shapes = { OUT_AND_BACK, LOOP, TWICE, EIGHT, ACROSS };
const trials: readonly (readonly [string, (one: Wobble, seed: number) => Trial])[] = [
  ...Object.entries(shapes).map(
    ([name, corners]) =>
      [name, (one: Wobble, seed: number) => receiveOn(walkThrough(corners), one, seed)] as const,
  ),
  ...PATHS.map(
    (path) =>
      [
        path.name,
        (one: Wobble, seed: number) => makeWalk({ ...path, parts: () => path.parts(1) }, one, seed),
      ] as const,
  ),
];
for (const [name, make] of trials) {
  const cells = WOBBLES.map((one) => {
    const offs: number[] = [];
    for (let i = 0; i < SEEDS; i++) {
      const route = new FollowedRoute([judgedPoints(make(one, 501 + i))]);
      const walk = make(one, 101 + i);
      const walked = new Map<number, number>();
      let metres = 0;
      for (const [k, real] of walk.truth.entries()) {
        const before = walk.truth[k - 1];
        if (before) metres += distance(before, real);
        walked.set(real.time, metres);
      }
      const follower = new RouteFollower(route);
      for (const point of judgedPoints(walk)) {
        follower.add(point);
        const progress = follower.progress();
        // By share: the recorded route is itself longer or shorter than the true one.
        const expected = route.length * (1 - (walked.get(point.time) ?? NaN) / metres);
        offs.push(progress?.status === 'on' ? Math.abs(progress.left - expected) : Infinity);
      }
    }
    const most = offs.reduce((a, b) => Math.max(a, b), 0);
    return `${mean(offs).toFixed(0)}, ${most.toFixed(0)}`;
  });
  console.log(`| ${name} | ${cells.join(' | ')} |`);
}

/** Straight on, and 25 times round the same circle. */
function time() {
  for (const turned of [0, 9000]) {
    const path = { name: 'long', parts: () => [[99_999, 1.4, turned]] as const };
    const [stretch, points] = [11, 12].map((seed) =>
      judgedPoints(makeWalk(path, wobble('wobbly'), seed)),
    );
    if (!stretch || !points) return;
    const took = (run: () => void) => {
      const start = performance.now();
      run();
      return performance.now() - start;
    };
    let route = new FollowedRoute([]);
    const prepared = took(() => (route = new FollowedRoute([stretch])));
    const follower = new RouteFollower(route);
    let longest = 0;
    const all = took(() => {
      for (const point of points)
        longest = Math.max(
          longest,
          took(() => follower.add(point)),
        );
    });
    const shown = took(() => {
      for (let i = 0; i < 1000; i++) follower.clone().progress();
    });
    console.log(
      `${stretch.length} points, ${(route.length / 1000).toFixed(0)} km, ${route.nodes} nodes: prepared in ${prepared.toFixed(0)} ms; ` +
        `${points.length} positions in ${all.toFixed(0)} ms, the longest ${longest.toFixed(1)} ms; ` +
        `shown in ${(shown / 1000).toFixed(3)} ms`,
      follower.progress(),
    );
  }
}
