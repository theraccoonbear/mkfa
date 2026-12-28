import {
  DividedRoute,
  EMPTY_TRACK,
  type LatLon,
  type Part,
  type Run,
  type SegmentedPoint,
  type Track,
  type Travel,
} from '@mkfa/core';
import type { Fix, Recording, Recordings } from '../../modules/recorder';
import { elapsedBetween, elapsedMs } from '../record/elapsed';
import { addInTurns } from '../record/judge';
import { extendJudged, maxGapOf, type Shown } from '../record/read';
import type { Choice } from './choice';

/** All that is needed of the recordings: a file has fixes before it is one of them. */
type Source = Pick<Recordings, 'fixes'>;

/**
 * How a finished recording is shown (ADR-1168): after KFA as a whole or in its parts on foot, or as
 * received since it was not made on foot, the user wants it so, or no route is reliable (ADR-1178).
 */
export type Kind = 'onFoot' | 'partOnFoot' | 'notOnFoot' | 'asRecorded' | 'unreliable';

/** Whether there is a route on foot, so that it has statistics and can be followed. */
export const isOnFoot = (kind: Kind | undefined) => kind === 'onFoot' || kind === 'partOnFoot';

/** The choice of the user is before what was found. */
export function kindOf(
  choice: Choice | undefined,
  { fast, notOnFoot }: Travel,
  unreliable: boolean,
): Kind {
  if (choice === 'asRecorded') return 'asRecorded';
  if (choice !== 'onFoot' && notOnFoot) return 'notOnFoot';
  if (choice !== 'onFoot' && fast.length > 0) return 'partOnFoot';
  return unreliable ? 'unreliable' : 'onFoot';
}

/** A part that was not made on foot. */
export interface Ride {
  /** As received. */
  readonly track: Track<Fix>;
  /** Milliseconds, pauses left out. */
  readonly duration: number;
}

/** What the map and the numbers are of. */
export interface View {
  readonly recording: Recording;
  readonly kind: Kind;
  readonly track: Track;
  /** The same as received, and how many fixes that are. */
  readonly received: Track<Fix>;
  readonly fixes: number;
  readonly leftOut: readonly LatLon[];
  readonly moved: readonly LatLon[];
  /** Those of both that nobody on foot could have reached (ADR-1153). */
  readonly runs: readonly Run[];
  /** Milliseconds, pauses left out. */
  readonly duration: number;
  /** When it was made, as pairs of Unix times in milliseconds. */
  readonly times: readonly (readonly [from: number, to: number])[];
  /** What is shown beside it. */
  readonly rides: readonly Ride[];
}

export interface Divided extends View {
  readonly unreliable: boolean;
}

/** One after the other, without anything between them. */
const joined = (parts: readonly Part<Fix>[]): Track<Fix> => ({
  stretches: parts.flatMap(({ received }) => received.stretches),
  distance: parts.reduce((metres, { received }) => metres + received.distance, 0),
});

/**
 * The parts on foot of a recording, each judged alone, and its rides. The fixes are read again: a
 * ride is known only when all of them have been read. Undefined once `stopped` says so.
 */
export async function divide(
  source: Source,
  recording: Recording,
  { fast }: Travel,
  stopped = () => false,
): Promise<Divided | undefined> {
  const route = new DividedRoute<Fix>(fast, maxGapOf(recording));
  let track: Track = EMPTY_TRACK;
  const leftOut: LatLon[] = [];
  const moved: LatLon[] = [];
  const runs: Run[] = [];
  const take = (part: {
    readonly points: readonly SegmentedPoint[];
    readonly leftOut: readonly LatLon[];
    readonly moved: readonly LatLon[];
    readonly runs: readonly Run[];
  }) => {
    track = extendJudged(track, part.points);
    leftOut.push(...part.leftOut);
    moved.push(...part.moved);
    runs.push(...part.runs);
  };
  for (let after = 0; !stopped();) {
    const fixes = await source.fixes(recording.id, after);
    const last = fixes.at(-1);
    if (last) {
      take(await addInTurns(route, fixes));
      after = last.id;
      continue;
    }
    const open = route.provisional();
    take(open);
    const { parts } = route;
    const walks = parts.filter(({ onFoot }) => onFoot);
    return {
      recording,
      kind: 'partOnFoot',
      track,
      received: joined(walks),
      fixes: walks.reduce((sum, walk) => sum + walk.fixes, 0),
      leftOut,
      moved,
      runs,
      duration: walks.reduce((ms, { from, to }) => ms + elapsedBetween(recording, from, to), 0),
      times: walks.map(({ from, to }) => [from, to]),
      rides: parts
        .filter(({ onFoot }) => !onFoot)
        .map(({ received, from, to }) => ({
          track: received,
          duration: elapsedBetween(recording, from, to),
        })),
      unreliable: open.unreliable,
    };
  }
  return undefined;
}

/** What to show of a recording that has been read, and by the `choice` of the user. Undefined once `stopped` says so. */
export async function viewOf(
  source: Source,
  shown: Shown,
  choice: Choice | undefined,
  stopped = () => false,
): Promise<View | undefined> {
  const { recording, travel, track, received, fixes, leftOut, moved, runs, unreliable } = shown;
  const found = kindOf(choice, travel, unreliable);
  const divided =
    found === 'partOnFoot' ? await divide(source, recording, travel, stopped) : undefined;
  if (stopped()) return undefined;
  if (divided && !divided.unreliable) return divided;
  const kind = divided ? 'unreliable' : found;
  return {
    recording,
    kind,
    track: kind === 'onFoot' ? track : received,
    ...{ received, fixes, leftOut, moved, runs },
    duration: elapsedMs(recording, recording.endedAt ?? 0),
    times: [[-Infinity, Infinity]],
    rides: [],
  };
}

/** Its lines in the order of their times, and those of them that are rides. */
export function linesOf(view: View, asReceived = false) {
  const rides = view.rides.flatMap(({ track }) => track.stretches);
  const route = (asReceived ? view.received : view.track).stretches;
  if (rides.length === 0) return { stretches: route, rides };
  const stretches = [...route, ...rides].sort((a, b) => (a[0]?.time ?? 0) - (b[0]?.time ?? 0));
  return { stretches, rides };
}
