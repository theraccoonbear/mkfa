/**
 * Prints how well fixes are judged on synthetic routes, for ADR-1074:
 *
 *   scripts/dev.sh node packages/core/tools/judge-report.ts
 */
import { Judge, judgeFixes, PACE_WINDOW, type SegmentedFix } from '../src/index.ts';
import {
  CASES,
  everyHalfMinute,
  everySecond,
  forward,
  hindsight,
  judged,
  makeTrial,
  meanScore,
  type Method,
  type Rate,
  random,
  untouched,
  uneven,
} from '../test/flaky.ts';

const percent = (share: number) => (Number.isNaN(share) ? '-' : `${(share * 100).toFixed(1)}%`);
/** Seeds from 1 on were used to choose the constants, so these were not seen before. */
const FIRST_SEED = Number(process.argv[2] ?? 101);
const METHODS: readonly Method[] = [untouched, forward, hindsight, judged];
const RATES: readonly (readonly [string, Rate])[] = [
  ['1 s', everySecond],
  ['1 to 30 s', uneven],
  ['30 s', everyHalfMinute],
];

for (const [name, rate] of RATES) {
  console.log(`\nA fix every ${name}: raw / forward / hindsight / judged\n`);
  console.log('| Case | Error, m | Distance off | Climb off, m | Wrong caught | Good touched |');
  console.log('|---|---|---|---|---|---|');
  for (const one of CASES) {
    const all = METHODS.map((method) => meanScore(one, rate, method, FIRST_SEED));
    const cell = (show: (score: (typeof all)[number]) => string, from = 0) =>
      all.slice(from).map(show).join(' / ');
    console.log(
      `| ${one.name} | ${cell(({ error }) => error.toFixed(1))} | ${cell(({ distance }) => percent(distance))} | ${cell(({ climb }) => climb.toFixed(0))} | ${cell(({ caught }) => percent(caught), 1)} | ${cell(({ touched }) => percent(touched), 1)} |`,
    );
  }
}

console.log('\nWindow of the pace, 1 s and 1 to 30 s: distance off, wrong caught, good touched\n');
const WINDOWS = [30, 60, 120, 240, 480];
console.log(
  `| Case | ${WINDOWS.map((w) => `${w} s${w === PACE_WINDOW ? ' (used)' : ''}`).join(' | ')} |`,
);
console.log(`|---|${WINDOWS.map(() => '---|').join('')}`);
for (const one of CASES) {
  const cells = WINDOWS.map((window) =>
    [everySecond, uneven]
      .map((rate) => {
        const { distance, caught, touched } = meanScore(
          one,
          rate,
          (f) => judgeFixes(f, window),
          FIRST_SEED,
        );
        return [distance, caught, touched].map(percent).join(' ');
      })
      .join('; '),
  );
  console.log(`| ${one.name} | ${cells.join(' | ')} |`);
}

const HUNDRED_THOUSAND = 100_000;
/** One recording after the other, an hour apart, all in one segment. */
const joined = (trials: readonly (typeof CASES)[number][]) => {
  const fixes: SegmentedFix[] = [];
  for (let i = 0; fixes.length < HUNDRED_THOUSAND; i++) {
    const one = trials[i % trials.length] as (typeof CASES)[number];
    for (const fix of makeTrial(one, FIRST_SEED + i, everySecond).fixes) {
      fixes.push({ ...fix, time: fix.time + i * 3_600_000 });
    }
  }
  return fixes.slice(0, HUNDRED_THOUSAND);
};
const all = joined(CASES);
const next = random(1);
const nonsense = all.map((fix) => ({ ...fix, lat: 43 + next(), lon: -89 + next() }));
for (const [name, fixes] of [
  ['clean', joined(CASES.slice(0, 1))],
  ['all cases', all],
  ['nothing but nonsense', nonsense],
] as const) {
  const start = performance.now();
  judgeFixes(fixes);
  const seconds = (performance.now() - start) / 1000;
  const judge = new Judge();
  let [open, most] = [0, 0];
  for (const fix of fixes) {
    open += 1 - judge.add([fix]).length;
    most = Math.max(most, open);
  }
  console.log(
    `\n${fixes.length} fixes, ${name}: ${seconds.toFixed(2)} s, at most ${most} not final`,
  );
}
