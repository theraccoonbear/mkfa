import {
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
  type Travel,
} from '@mkfa/core';
import type { Fix, Recording, Recordings } from '../../modules/recorder';
import { type Kind, linesOf, type Ride, type View, viewOf } from '../history/view';
import { maxGapOf, read } from '../record/read';
import { BUSY_MS, nextTask } from '../turns';
import type { Format, GpxFile } from './limits';
import { rawWriter } from './raw';

/** What a file would add, for a look before it does: as the recordings will be shown (ADR-1168). */
export interface Preview {
  readonly recordings: readonly ImportedRecording[];
  readonly withoutTime: number;
  /** All that is drawn, and the lines of the rides in it. */
  readonly stretches: readonly (readonly LatLon[])[];
  readonly rideLines: readonly (readonly LatLon[])[];
  /**
   * Of all recordings together: a file with a walk and a drive is one with a part on foot, also
   * when each is a recording of its own.
   */
  readonly kind: Kind;
  readonly travel: Travel;
  /** Metres and milliseconds, by the same rules as in the list. Without the rides. */
  readonly distance: number;
  readonly duration: number;
  /** What is not on foot beside something that is. */
  readonly rides: readonly Ride[];
  /** How many of the recordings have no reliable route (ADR-1178). */
  readonly unreliable: number;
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
        return await summed(made, stopped);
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

/** Fixes judged before it is asked whether somebody still waits. */
const PAGE = 2000;

async function summed(
  { recordings, withoutTime }: GpxRecordings,
  stopped: () => boolean,
): Promise<Preview | undefined> {
  const views: View[] = [];
  const fast: Travel['fast'][number][] = [];
  let points = 0;
  let backwards = 0;
  let startedAt = Infinity;
  let endedAt = -Infinity;
  for (const recording of recordings) {
    const fixes: Fix[] = [];
    for (const [segment, { fixes: count }] of recording.segments.entries()) {
      for (const fix of recording.fixes.slice(fixes.length, fixes.length + count)) {
        const last = fixes.at(-1);
        if (last?.segment === segment && fix.time < last.time) backwards++;
        fixes.push({ ...fix, segment, id: fixes.length + 1 });
      }
    }
    const source = {
      fixes: async (_: number, after: number) => fixes.slice(after, after + PAGE),
    };
    const shown = await read(source, asStored(recording), undefined, stopped);
    const view = shown && (await viewOf(source, shown, undefined, stopped));
    if (!view) return undefined;
    views.push(view);
    fast.push(...shown.travel.fast);
    points += recording.fixes.length;
    startedAt = Math.min(startedAt, recording.startedAt);
    endedAt = Math.max(endedAt, recording.endedAt);
  }
  return {
    ...{ recordings, withoutTime },
    ...together(views, fast),
    ...{ points, backwards, startedAt, endedAt },
  };
}

/** The recording that it will be, except for its id. */
const asStored = ({ startedAt, endedAt, segments }: ImportedRecording): Recording => ({
  id: 0,
  ...{ startedAt, endedAt },
  imported: true,
  segments: segments.map(({ cause, startedAt: from, endedAt: to }, id) => ({
    ...{ id, cause, startedAt: from },
    ...(to !== null && { endedAt: to }),
  })),
});

function together(views: readonly View[], fast: Travel['fast']) {
  const notOnFoot = views.every(({ kind }) => kind === 'notOnFoot');
  // Beside a walk, a drive that is a recording of its own is a ride too.
  const isRide = ({ kind }: View) => kind === 'notOnFoot' && !notOnFoot;
  const rides = views.flatMap((view): readonly Ride[] =>
    isRide(view) ? [{ track: view.received, duration: view.duration }] : view.rides,
  );
  const counted = views.filter((view) => !isRide(view));
  const unreliable = views.filter(({ kind }) => kind === 'unreliable').length;
  const kind: Kind = notOnFoot
    ? 'notOnFoot'
    : rides.length > 0
      ? 'partOnFoot'
      : unreliable === views.length
        ? 'unreliable'
        : 'onFoot';
  return {
    stretches: views.flatMap((view) => linesOf(view).stretches),
    rideLines: rides.flatMap(({ track }) => track.stretches),
    kind,
    travel: { fast, notOnFoot },
    distance: counted.reduce((sum, { track }) => sum + track.distance, 0),
    duration: counted.reduce((sum, { duration }) => sum + duration, 0),
    ...{ rides, unreliable },
  };
}

/** What a written file contains, for a look before it is shared. */
export interface Contents {
  readonly points: number;
  /** Above sea level, which only a GPX file has. */
  readonly elevations: boolean;
  readonly times: readonly [number, number] | undefined;
  /** Whether it has events of the recorder, which only raw data can have. */
  readonly events?: boolean;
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
  // The fixes matter more: events that cannot be read do not keep them from being shared.
  const events = gpx
    ? undefined
    : await source.events(recording.id).then(
        (noted) => noted ?? undefined,
        () => null,
      );
  const writer = gpx ?? rawWriter(recording, events);
  for (let after = 0; !stopped();) {
    const fixes = await source.fixes(recording.id, after);
    const last = fixes.at(-1);
    if (!last) {
      await append(writer.end());
      const { points, times } = writer;
      return {
        points,
        elevations: gpx?.elevations ?? false,
        times,
        ...(events?.length && { events: true }),
      };
    }
    await append(writer.add(fixes));
    after = last.id;
    await nextTask();
  }
  return undefined;
}
