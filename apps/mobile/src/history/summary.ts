import {
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  JUDGEMENT_SETTINGS,
  type SegmentedPoint,
  type Track,
  TravelFinder,
} from '@mkfa/core';
import type { Recording, Recordings, Summary } from '../../modules/recorder';
import { elapsedMs } from '../record/elapsed';
import { addInTurns } from '../record/judge';
import { maxGapOf } from '../record/read';
import { PROBE, probeFixes } from './probe';

/** The distance goes on from the last point, so no more of a long recording is held in memory. */
function measure(track: Track, points: readonly SegmentedPoint[], maxGap = Infinity): Track {
  const { stretches, distance } = extendTrack(track, points, maxGap);
  const last = stretches.at(-1)?.at(-1);
  return { stretches: last ? [[last]] : [], distance };
}

const numbers = (recording: Recording, track: Track): Omit<Summary, 'version'> => ({
  distance: track.distance,
  duration: Math.round(elapsedMs(recording, recording.endedAt ?? recording.startedAt)),
});

/**
 * Names the calculation by its result for the probe and the settings of the
 * judgement, so that summaries made before a change, here or in packages/core,
 * are found and replaced without anybody having to raise a number. Raise the
 * prefix for a change that shows in neither.
 */
function summaryVersion(): string {
  const route = new JudgedRoute();
  const final = measure(EMPTY_TRACK, route.add(probeFixes()).points);
  const { distance, duration } = numbers(PROBE, measure(final, route.provisional().points));
  return [3, distance.toFixed(3), duration, ...JUDGEMENT_SETTINGS].join(':');
}

let version: string | undefined;
/** Calculated when it is first needed, not while the app starts. */
export const currentVersion = () => (version ??= summaryVersion());

/** Calculates from all fixes. Nothing when the recording is gone or `stopped` says so. */
export async function summarize(
  source: Recordings,
  id: number,
  stopped = () => false,
): Promise<Summary | undefined> {
  const recording = await source.find(id);
  if (!recording) return undefined;
  const route = new JudgedRoute(maxGapOf(recording));
  const finder = new TravelFinder();
  let track: Track = EMPTY_TRACK;
  let received: Track = EMPTY_TRACK;
  for (let after = 0; !stopped();) {
    const fixes = await source.fixes(id, after);
    const last = fixes.at(-1);
    if (!last) {
      const open = route.provisional();
      // What was not made on foot, or has no reliable route, is shown as received
      // (ADR-1168, ADR-1178).
      const asRecorded = finder.travel().notOnFoot || open.unreliable;
      const shown = asRecorded ? received : measure(track, open.points);
      return { version: currentVersion(), ...numbers(recording, shown) };
    }
    track = measure(track, (await addInTurns(route, fixes)).points);
    received = measure(received, fixes, maxGapOf(recording));
    finder.add(fixes);
    after = last.id;
  }
  return undefined;
}
