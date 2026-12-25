import { EMPTY_TRACK, extendTrack, type SegmentedPoint, type Track } from '@mkfa/core';
import type { Recording, Recordings, Summary } from '../../modules/recorder';
import { elapsedMs } from '../record/elapsed';
import { maxGapOf } from '../record/read';

/** The distance goes on from the last point, so no more of a long recording is held in memory. */
function measure(
  track: Track<SegmentedPoint>,
  points: Iterable<SegmentedPoint>,
  maxGap?: number,
): Track<SegmentedPoint> {
  const { stretches, distance } = extendTrack(track, points, maxGap);
  const last = stretches.at(-1)?.at(-1);
  return { stretches: last ? [[last]] : [], distance };
}

const numbers = (recording: Recording, track: Track): Omit<Summary, 'version'> => ({
  distance: track.distance,
  duration: Math.round(elapsedMs(recording, recording.endedAt ?? recording.startedAt)),
});

/**
 * A made-up recording with each case the calculation treats differently: a
 * short pause, an interruption, a gap that is just bridged and one that is not, a
 * repeated time, an invalid position and a clock that was set back.
 */
const PROBE: Recording = {
  id: 0,
  startedAt: 0,
  endedAt: 200_000,
  segments: [
    { id: 1, cause: 'START', startedAt: 0, endedAt: 40_000 },
    { id: 2, cause: 'RESUME', startedAt: 44_000 },
    { id: 3, cause: 'RESUME', startedAt: 100_000 },
  ],
};
const PROBE_POINTS = [
  [1, 0, 43.41, -89.74],
  [1, 1, 43.42, -89.74],
  [1, 1, 43.43, -89.74],
  [1, 16, 43.42, -89.71],
  [1, 32, 43.48, -89.71],
  [1, 33, 91, 0],
  [1, 34, 43.49, -89.73],
  [2, 45, 43.52, -89.73],
  [2, 46, 43.52, -89.69],
  [3, 101, 43.55, -89.69],
  [3, 90, 43.61, -89.61],
  [3, 91, 43.61, -89.57],
].map(([segment = 0, seconds = 0, lat = 0, lon = 0]) => ({
  segment,
  time: seconds * 1000,
  lat,
  lon,
}));

/**
 * Names the calculation by its result for the probe, so that summaries made
 * before a change, here or in packages/core, are found and replaced without
 * anybody having to raise a number. Raise the prefix for a change that the
 * probe does not show.
 */
export function summaryVersion(): string {
  const { distance, duration } = numbers(PROBE, measure(EMPTY_TRACK, PROBE_POINTS));
  return `1:${distance.toFixed(3)}:${duration}`;
}

export const SUMMARY_VERSION = summaryVersion();

/** Calculates from all fixes. Nothing when the recording is gone or `stopped` says so. */
export async function summarize(
  source: Recordings,
  id: number,
  stopped = () => false,
): Promise<Summary | undefined> {
  const recording = await source.find(id);
  let track: Track<SegmentedPoint> = EMPTY_TRACK;
  for (let after = 0; recording && !stopped();) {
    const fixes = await source.fixes(id, after);
    const last = fixes.at(-1);
    if (!last) return { version: SUMMARY_VERSION, ...numbers(recording, track) };
    track = measure(track, fixes, maxGapOf(recording));
    after = last.id;
  }
  return undefined;
}
