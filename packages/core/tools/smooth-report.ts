/**
 * Prints how far off distance, climb and position are before and after smoothing
 * on synthetic walks, for ADR-1099:
 *
 *   scripts/dev.sh node packages/core/tools/smooth-report.ts [--tuning]
 */
import {
  distance,
  elevationChange,
  JudgedRoute,
  judgeFixes,
  type SegmentedFix,
  type SegmentedPoint,
} from '../src/index.ts';
import type { Trial } from '../test/flaky.ts';
import {
  kalman,
  lengthOf,
  makeWalk,
  mean10,
  notSmoothed,
  PATHS,
  smooth,
  type Smoothing,
  thinned,
  TUNING,
  WOBBLES,
  type Wobble,
} from '../test/wobble.ts';

const tuning = process.argv[2] === '--tuning';
/** The seeds of the report were not used to choose the numbers either. */
const FIRST_SEED = tuning ? 1 : 101;
const SEEDS = 20;
const METHODS: readonly (readonly [string, Smoothing])[] = [
  ['judged', notSmoothed],
  ['every 10 s', thinned],
  ['mean', mean10],
  ['Kalman', kalman],
  ['local fit', smooth],
];

interface Score {
  /** By which share the distance is off, and metres for climb and position. */
  readonly off: number;
  readonly climb: number;
  readonly error: number;
}

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function score(walk: Trial, points: readonly SegmentedPoint[]): Score {
  const truth = new Map(walk.truth.map((real) => [real.time, real]));
  const squares = points.map((point) => {
    const real = truth.get(point.time);
    return real ? distance(point, real) ** 2 : 0;
  });
  return {
    off: lengthOf(points) / walk.metres - 1,
    climb: (elevationChange(points)?.gain ?? 0) - walk.climb,
    error: Math.sqrt(mean(squares)),
  };
}

const withoutAccuracy = ({ accuracy, ...fix }: SegmentedFix): SegmentedFix =>
  accuracy === undefined ? fix : { ...fix };

type Scores = readonly (readonly Score[])[];
const paths = tuning ? TUNING : PATHS;

/** For each path and wobble, the scores of each method. */
function measure(every = 1, bare = false): Map<string, readonly Scores[]> {
  return new Map(
    paths.map((path) => [
      path.name,
      WOBBLES.map((wobble) => {
        const scores = METHODS.map((): Score[] => []);
        for (let i = 0; i < (wobble.position.length > 0 ? SEEDS : 1); i++) {
          const walk = makeWalk(path, wobble, FIRST_SEED + i, every);
          const fixes = bare ? walk.fixes.map(withoutAccuracy) : walk.fixes;
          const judgements = judgeFixes(fixes);
          for (const [m, [, method]] of METHODS.entries()) {
            scores[m]?.push(score(walk, method(fixes, judgements)));
          }
        }
        return scores;
      }),
    ]),
  );
}

function table(
  title: string,
  measured: Map<string, readonly Scores[]>,
  show: (scores: readonly Score[]) => string,
) {
  console.log(`\n${title}: ${METHODS.map(([name]) => name).join(' / ')}\n`);
  console.log(`| Path | ${WOBBLES.map(({ name }) => name).join(' | ')} |`);
  console.log(`|---|${WOBBLES.map(() => '---|').join('')}`);
  for (const [name, wobbles] of measured) {
    const cells = wobbles.map((methods) => methods.map(show).join(' / '));
    console.log(`| ${name} | ${cells.join(' | ')} |`);
  }
}

const percent = (scores: readonly Score[]) => (mean(scores.map(({ off }) => off)) * 100).toFixed(1);
const usual = measure();
table('Distance off, %', usual, percent);
table('Error of a position, m', usual, (all) => mean(all.map(({ error }) => error)).toFixed(1));
table('Climb off, m', usual, (all) => mean(all.map(({ climb }) => climb)).toFixed(0));
table('Distance off without accuracy, %', measure(1, true), percent);
table('Distance off with a fix every 5 s, %', measure(5), percent);
const climbs = paths.map((path) => {
  const { climb } = makeWalk(path, WOBBLES[0] as Wobble, FIRST_SEED);
  return `${path.name} ${climb.toFixed(0)}`;
});
console.log(`\nTrue climb, m: ${climbs.join(', ')}`);

const { fixes } = makeWalk(
  { name: '100,000 fixes', parts: () => [[99_999, 1.3, 9000]] },
  WOBBLES[2] as Wobble,
  1,
);
const time = (run: () => void) => {
  const start = performance.now();
  run();
  return ((performance.now() - start) / 1000).toFixed(2);
};
const judge = time(() => judgeFixes(fixes));
let longest = 0;
const both = time(() => {
  const route = new JudgedRoute();
  for (let from = 0; from < fixes.length; from += 50) {
    const start = performance.now();
    route.add(fixes.slice(from, from + 50));
    longest = Math.max(longest, performance.now() - start);
  }
  route.provisional();
});
console.log(
  `\n${fixes.length} fixes: judged in ${judge} s, judged and smoothed in ${both} s, 50 at a time, of which the longest took ${longest.toFixed(0)} ms`,
);
