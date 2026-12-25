import {
  EMPTY_TRACK,
  JudgedRoute,
  JUDGEMENT_SETTINGS,
  type JudgedPart,
  type Track,
} from '@mkfa/core';
import type { Recording, Recordings, Summary } from '../../modules/recorder';
import { elapsedMs } from '../record/elapsed';
import { addInTurns } from '../record/judge';
import { extendJudged, maxGapOf } from '../record/read';
import { PROBE, probeFixes } from './probe';

/** The distance goes on from the last point, so no more of a long recording is held in memory. */
function measure(track: Track, { points }: JudgedPart): Track {
  const { stretches, distance } = extendJudged(track, points);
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
 * are found and replaced without anybody having to raise a number. Raise the prefix for a change that the
 * probe does not show.
 */
function summaryVersion(): string {
  const route = new JudgedRoute();
  const final = measure(EMPTY_TRACK, route.add(probeFixes()));
  const { distance, duration } = numbers(PROBE, measure(final, route.provisional()));
  return [2, distance.toFixed(3), duration, ...JUDGEMENT_SETTINGS].join(':');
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
  let track: Track = EMPTY_TRACK;
  for (let after = 0; !stopped();) {
    const fixes = await source.fixes(id, after);
    const last = fixes.at(-1);
    if (!last) {
      track = measure(track, route.provisional());
      return { version: currentVersion(), ...numbers(recording, track) };
    }
    track = measure(track, await addInTurns(route, fixes));
    after = last.id;
  }
  return undefined;
}
