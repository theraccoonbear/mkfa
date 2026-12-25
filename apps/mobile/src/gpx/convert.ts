import {
  extendTrack,
  EMPTY_TRACK,
  GpxError,
  loadGeoid,
  MAX_GPX_RECORDINGS,
  MAX_SEGMENTS,
  readGpxInSteps,
  recordingsFrom,
  recordingWriter,
  type GpxObstacle,
  type GpxRecordings,
  type ImportedRecording,
  type LatLon,
} from '@mkfa/core';
import type { Recording, Recordings } from '../../modules/recorder';
import { elapsedMs } from '../record/elapsed';
import { maxGapOf } from '../record/read';
import type { Format, GpxFile } from './limits';
import { rawWriter } from './raw';

/** Longest time in one go, so that the app still answers to touch. */
const BUSY_MS = 40;

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** What a file would add, for a look before it does. */
export interface Preview {
  readonly recordings: readonly ImportedRecording[];
  readonly withoutTime: number;
  readonly stretches: readonly (readonly LatLon[])[];
  /** Metres and milliseconds, by the same rules as in the list. */
  readonly distance: number;
  readonly duration: number;
  readonly points: number;
  /** How often a point is earlier than the one before it. */
  readonly backwards: number;
  readonly startedAt: number;
  readonly endedAt: number;
}

/** Says in plain words why a file cannot become a recording. Never quotes the file. */
export class Refusal extends Error {}

const OBSTACLES: Record<GpxObstacle, string> = {
  noTrack:
    'The file has no recorded track. Planned routes and single places cannot become a recording.',
  noTimes:
    'The track in this file has no times, perhaps because it was planned and not recorded. ' +
    'A recording needs them, and the app does not make them up.',
  manyTracks: `The file has more than ${MAX_GPX_RECORDINGS} tracks.`,
  manySegments: `A track in this file has more than ${MAX_SEGMENTS} parts.`,
};
const TOO_LARGE = 'The file is too large.';

function reasonOf({ fault, line }: GpxError): string {
  switch (fault) {
    case 'version':
      return 'The file is not in version 1.1 of GPX, the only one that the app reads.';
    case 'damaged':
      return `The GPX file is damaged or incomplete, at line ${line}.`;
    case 'large':
      return TOO_LARGE;
    default:
      return 'This is not a GPX file that the app can read.';
  }
}

/**
 * Reads the file in short turns. `progress` hears the share that is done.
 * Undefined once `stopped` says so. Throws a Refusal when there is no recording
 * in the file, and anything else when it cannot be read.
 */
export async function preview(
  file: GpxFile,
  progress: (share: number) => void,
  stopped: () => boolean,
): Promise<Preview | undefined> {
  const [text, geoid] = await Promise.all([file.read(), loadGeoid()]);
  if (text === null) throw new Refusal(TOO_LARGE);
  const steps = readGpxInSteps(text);
  try {
    for (let since = Date.now(); !stopped();) {
      const step = steps.next();
      if (step.done) {
        await nextTask();
        const made = recordingsFrom(step.value, geoid);
        if (typeof made === 'string') throw new Refusal(OBSTACLES[made]);
        await nextTask();
        return summed(made);
      }
      if (Date.now() - since < BUSY_MS) continue;
      progress(step.value);
      await nextTask();
      since = Date.now();
    }
  } catch (error) {
    throw error instanceof GpxError ? new Refusal(reasonOf(error)) : error;
  }
  return undefined;
}

function summed({ recordings, withoutTime }: GpxRecordings): Preview {
  const stretches: (readonly LatLon[])[] = [];
  let distance = 0;
  let duration = 0;
  let points = 0;
  let backwards = 0;
  let startedAt = Infinity;
  let endedAt = -Infinity;
  for (const recording of recordings) {
    const segments = recording.segments.map(({ endedAt: end, ...segment }, i) => ({
      id: i,
      cause: segment.cause,
      startedAt: segment.startedAt,
      ...(end !== null && { endedAt: end }),
    }));
    let from = 0;
    for (const { fixes: count } of recording.segments) {
      const fixes = recording.fixes.slice(from, from + count);
      const track = extendTrack(
        EMPTY_TRACK,
        fixes.map((fix) => ({ ...fix, segment: 0 })),
        Infinity,
      );
      for (const stretch of track.stretches) stretches.push(stretch);
      backwards += track.stretches.length - 1;
      distance += track.distance;
      from += count;
    }
    duration += elapsedMs({ ...recording, id: 0, segments }, recording.endedAt);
    points += recording.fixes.length;
    startedAt = Math.min(startedAt, recording.startedAt);
    endedAt = Math.max(endedAt, recording.endedAt);
  }
  return {
    recordings,
    withoutTime,
    stretches,
    distance,
    duration,
    points,
    backwards,
    startedAt,
    endedAt,
  };
}

/** What a written file contains, for a look before it is shared. */
export interface Contents {
  readonly points: number;
  /** Above sea level, which only a GPX file has. */
  readonly elevations: boolean;
  readonly times: readonly [number, number] | undefined;
}

/** Writes a recording page by page. Undefined once `stopped` says so. */
export async function writeRecording(
  source: Recordings,
  recording: Recording,
  format: Format,
  append: (text: string) => Promise<void>,
  stopped: () => boolean,
): Promise<Contents | undefined> {
  const gpx =
    format === 'gpx' ? recordingWriter(await loadGeoid(), maxGapOf(recording)) : undefined;
  const writer = gpx ?? rawWriter(recording);
  for (let after = 0; !stopped();) {
    const fixes = await source.fixes(recording.id, after);
    const last = fixes.at(-1);
    if (!last) {
      await append(writer.end());
      const { points, times } = writer;
      return { points, elevations: gpx?.elevations ?? false, times };
    }
    await append(writer.add(fixes));
    after = last.id;
    await nextTask();
  }
  return undefined;
}
