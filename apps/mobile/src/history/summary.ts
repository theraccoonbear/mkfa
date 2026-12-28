import {
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  JUDGEMENT_SETTINGS,
  type SegmentedPoint,
  type Track,
  TravelFinder,
} from '@mkfa/core';
import type { FinishedRecording, Recording, Recordings, Summary } from '../../modules/recorder';
import { elapsedMs } from '../record/elapsed';
import { addInTurns } from '../record/judge';
import { maxGapOf } from '../record/read';
import { type Choice, choiceOf } from './choice';
import { PROBE, probeFixes } from './probe';
import { divide, type Kind, kindOf } from './view';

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
  return [4, distance.toFixed(3), duration, ...JUDGEMENT_SETTINGS].join(':');
}

let version: string | undefined;
/** Calculated when it is first needed, not while the app starts. */
export const currentVersion = () => (version ??= summaryVersion());

/** What the list says beside the numbers. */
type Noted = Exclude<Kind, 'onFoot' | 'unreliable'>;

/**
 * The store has no fields for what the numbers are of, and a migration would keep older builds from
 * opening the recordings (ADR-1159). So it stands behind the version, with the choice that led to it.
 */
const versionOf = (choice: Choice | undefined, kind: Kind) =>
  choice || (kind !== 'onFoot' && kind !== 'unreliable')
    ? [currentVersion(), choice ?? '', kind].join('|')
    : currentVersion();

/** What the numbers are of, unless it is the whole recording after the clean-up. */
export function noteOf({ version }: Summary): Noted | undefined {
  const kind = version.split('|')[2];
  return kind === 'partOnFoot' || kind === 'notOnFoot' || kind === 'asRecorded' ? kind : undefined;
}

/** Whether the numbers are by this calculation and by what the user says now. */
export function isCurrent(recording: FinishedRecording): boolean {
  const [by, choice = ''] = recording.summary?.version.split('|') ?? [];
  return by === currentVersion() && choice === (choiceOf(recording) ?? '');
}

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
      const travel = finder.travel();
      const choice = choiceOf(recording);
      const kind = kindOf(choice, travel, open.unreliable);
      if (kind === 'partOnFoot') {
        const divided = await divide(source, recording, travel, stopped);
        if (!divided) return undefined;
        const { track: walked, duration, unreliable } = divided;
        if (!unreliable) {
          const version = versionOf(choice, kind);
          return { version, distance: walked.distance, duration: Math.round(duration) };
        }
        return { version: versionOf(choice, 'unreliable'), ...numbers(recording, received) };
      }
      // The others are as received (ADR-1168, ADR-1178).
      const shown = kind === 'onFoot' ? measure(track, open.points) : received;
      return { version: versionOf(choice, kind), ...numbers(recording, shown) };
    }
    track = measure(track, (await addInTurns(route, fixes)).points);
    received = measure(received, fixes, maxGapOf(recording));
    finder.add(fixes);
    after = last.id;
  }
  return undefined;
}
