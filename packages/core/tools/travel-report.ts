/**
 * Prints what becomes of synthetic travel of any speed (ADR-1168): its distance as recorded and
 * after KFA, and how it is shown.
 *
 *   scripts/dev.sh node packages/core/tools/travel-report.ts
 */
import {
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  judgeFixes,
  MAX_GAP_MS,
  MILE,
  type SegmentedFix,
  TravelFinder,
} from '../src/index.ts';
import { FAST, measured, ON_FOOT, travel, type Travelled, unmeasured } from '../test/rides.ts';

const miles = (metres: number) => (metres / MILE).toFixed(2);
function afterKfa(fixes: readonly SegmentedFix[]): string {
  // The judgement cannot do every walk yet (#178).
  if (judgeFixes(fixes).length < fixes.length) return 'fails';
  const route = new JudgedRoute();
  const points = [...route.add(fixes).points, ...route.provisional().points];
  return miles(extendTrack(EMPTY_TRACK, points, Infinity).distance);
}
const both: readonly Travelled[] = [
  {
    name: 'hike of 60 min, then a drive of 45 min',
    legs: [
      { seconds: 3600, speed: 1.4 },
      { seconds: 2700, speed: 15 },
    ],
  },
];

console.log('| Travel | Speed measured | True, mi | As received, mi | After KFA, mi | Shown |');
console.log('|---|---|---|---|---|---|');
for (const one of [...FAST, ...ON_FOOT, ...both]) {
  for (const meter of [measured, unmeasured]) {
    const { fixes, metres } = travel(one, { seed: 101, meter });
    const received = extendTrack(EMPTY_TRACK, fixes, MAX_GAP_MS).distance;
    const finder = new TravelFinder();
    finder.add(fixes);
    const { fast, notOnFoot } = finder.travel();
    const shown = !notOnFoot
      ? 'KFA'
      : fast.some(({ muchTooFast }) => muchTooFast)
        ? 'as recorded, much too fast'
        : 'as recorded';
    const cells = [
      one.name,
      meter === measured ? 'yes' : 'no',
      ...[metres, received].map(miles),
      afterKfa(fixes),
    ];
    console.log(`| ${[...cells, shown].join(' | ')} |`);
  }
}
