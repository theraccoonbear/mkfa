/**
 * Prints what becomes of synthetic travel of any speed (ADR-1168): its distance as recorded and
 * after KFA, and how it is shown. Then the parts of recordings with a walk and a ride.
 *
 *   scripts/dev.sh node packages/core/tools/travel-report.ts
 */
import {
  DividedRoute,
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  judgeFixes,
  MAX_GAP_MS,
  MILE,
  type SegmentedFix,
  TravelFinder,
} from '../src/index.ts';
import type { Leg } from '../test/flaky.ts';
import { FAST, measured, MPH, ON_FOOT, travel, type Travelled, unmeasured } from '../test/rides.ts';

const miles = (metres: number) => (metres / MILE).toFixed(2);
function travelOf(fixes: readonly SegmentedFix[]) {
  const finder = new TravelFinder();
  finder.add(fixes);
  return finder.travel();
}
function afterKfa(fixes: readonly SegmentedFix[]): string {
  // The judgement cannot do every walk yet (#178).
  if (judgeFixes(fixes).length < fixes.length) return 'fails';
  const route = new JudgedRoute();
  const points = [...route.add(fixes).points, ...route.provisional().points];
  return miles(extendTrack(EMPTY_TRACK, points, Infinity).distance);
}

console.log('| Travel | Speed measured | True, mi | As received, mi | After KFA, mi | Shown |');
console.log('|---|---|---|---|---|---|');
for (const one of [...FAST, ...ON_FOOT]) {
  for (const meter of [measured, unmeasured]) {
    const { fixes, metres } = travel(one, { seed: 101, meter });
    const received = extendTrack(EMPTY_TRACK, fixes, MAX_GAP_MS).distance;
    const { fast, notOnFoot } = travelOf(fixes);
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

const hike = (minutes: number): Leg => ({ seconds: minutes * 60, speed: 1.4 });
const drive = (minutes: number, mph = 40): Leg => ({ seconds: minutes * 60, speed: mph * MPH });
const both: readonly Travelled[] = [
  { name: 'Hike of 60 min, drive of 45 min', legs: [hike(60), drive(45)] },
  { name: 'Drive of 20 min, hike of 60 min', legs: [drive(20), hike(60)] },
  { name: 'Drive, hike of 60 min, drive', legs: [drive(20), hike(60), drive(20)] },
  { name: 'Hike of 40 min, drive, hike of 30 min', legs: [hike(40), drive(20), hike(30)] },
  { name: 'Hike of 60 min, bicycle at 15 mph', legs: [hike(60), drive(30, 15)] },
  {
    name: 'Hike of 60 min, 10 min at 10 mph, drive',
    legs: [hike(60), drive(10, 10), drive(30)],
  },
  {
    name: 'Hike of 60 min, drive with a jam of 10 min at 2 mph',
    legs: [hike(60), drive(15), drive(10, 2), drive(15)],
  },
];

console.log(
  '\n| Travel | Speed measured | On foot, true, mi | On foot, shown, mi | Rides, true, mi | Rides, shown, mi | Largest error of a boundary, s |',
);
console.log('|---|---|---|---|---|---|---|');
for (const one of both) {
  for (const meter of [measured, unmeasured]) {
    const { fixes, truth } = travel(one, { seed: 101, meter });
    const route = new DividedRoute(travelOf(fixes).fast);
    const points = [...route.add(fixes).points, ...route.provisional().points];
    const rides = route.parts.filter(({ onFoot }) => !onFoot);
    const lengthOf = (legs: readonly Leg[]) =>
      legs.reduce((sum, { seconds, speed }) => sum + seconds * speed, 0);
    const start = truth[0]?.time ?? 0;
    const ends = one.legs.map((_, i) =>
      one.legs.slice(0, i + 1).reduce((sum, { seconds }) => sum + seconds * 1000, start),
    );
    const errors = rides
      .flatMap(({ from, to }) => [from, to])
      .map((time) => Math.min(...[start, ...ends].map((end) => Math.abs(end - time))) / 1000);
    const cells = [
      one.name,
      meter === measured ? 'yes' : 'no',
      miles(lengthOf(one.legs.filter(({ speed }) => speed === 1.4))),
      miles(extendTrack(EMPTY_TRACK, points, Infinity).distance),
      miles(lengthOf(one.legs.filter(({ speed }) => speed !== 1.4))),
      miles(rides.reduce((sum, { received }) => sum + received.distance, 0)),
      errors.length > 0 ? Math.max(...errors).toFixed(0) : 'no ride',
    ];
    console.log(`| ${cells.join(' | ')} |`);
  }
}
