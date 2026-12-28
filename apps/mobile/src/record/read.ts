import {
  EMPTY_TRACK,
  extendTrack,
  JudgedRoute,
  MAX_GAP_MS,
  TravelFinder,
  type LatLon,
  type Run,
  type SegmentedPoint,
  type Track,
  type Travel,
} from '@mkfa/core';
import type { Fix, Recording, Recordings } from '../../modules/recorder';
import { addInTurns } from './judge';

/** A recording with as many of its fixes as have been read. */
export interface Shown {
  readonly recording: Recording;
  /** The judged route: what is drawn and measured (ADR-1074). The newest part can still change. */
  readonly track: Track;
  /** The part of it that no longer changes: the same stretches, with fewer points at the end. */
  readonly settled: Track;
  /** The same as received. */
  readonly received: Track<Fix>;
  /** Whether it was made on foot; if not, it is shown as received (ADR-1168). */
  readonly travel: Travel;
  /** No route could be worked out, so it is shown as received (ADR-1178). */
  readonly unreliable: boolean;
  /** Received positions that the judged route does not use, or has elsewhere. */
  readonly leftOut: readonly LatLon[];
  readonly moved: readonly LatLon[];
  /** Those of both that nobody on foot could have reached (ADR-1153). */
  readonly runs: readonly Run[];
  /** How many fixes have been read. */
  readonly fixes: number;
  /** The last one as received, which the judged route may leave out. */
  readonly last: Fix | undefined;
  readonly reading: Reading;
}

/** How far the reading of a recording has got. It goes on from here after a failure too. */
interface Reading {
  readonly route: JudgedRoute;
  readonly finder: TravelFinder;
  /** What is final, without the provisional rest. */
  track: Track;
  received: Track<Fix>;
  leftOut: readonly LatLon[];
  moved: readonly LatLon[];
  runs: readonly Run[];
  fixes: number;
  last: Fix | undefined;
}

/** The longest time between two fixes of a segment that are connected (ADR-1042). */
export const maxGapOf = ({ imported }: Recording) => (imported ? Infinity : MAX_GAP_MS);

/** Judged points have a new segment after each gap already. */
export const extendJudged = (track: Track, points: readonly SegmentedPoint[]) =>
  extendTrack(track, points, Infinity);

/**
 * Reads the fixes that `before` does not have yet, and is `before` itself when nothing is new.
 * Undefined once `stopped` says so.
 */
export async function read(
  source: Pick<Recordings, 'fixes'>,
  recording: Recording,
  before: Shown | undefined,
  stopped = () => false,
): Promise<Shown | undefined> {
  const known = before?.recording.id === recording.id ? before : undefined;
  const reading: Reading = known?.reading ?? {
    route: new JudgedRoute(maxGapOf(recording)),
    finder: new TravelFinder(),
    track: EMPTY_TRACK,
    received: EMPTY_TRACK,
    leftOut: [],
    moved: [],
    runs: [],
    fixes: 0,
    last: undefined,
  };
  while (!stopped()) {
    const fixes = await source.fixes(recording.id, reading.last?.id ?? 0);
    if (fixes.length === 0) {
      if (known?.fixes === reading.fixes) {
        return known.recording === recording ? known : { ...known, recording };
      }
      const { route, track, received, leftOut, moved, runs, last } = reading;
      const open = route.provisional();
      return {
        recording,
        track: extendJudged(track, open.points),
        settled: track,
        received,
        travel: reading.finder.travel(),
        unreliable: open.unreliable,
        leftOut: [...leftOut, ...open.leftOut],
        moved: [...moved, ...open.moved],
        runs: [...runs, ...open.runs],
        fixes: reading.fixes,
        last,
        reading,
      };
    }
    const final = await addInTurns(reading.route, fixes);
    reading.finder.add(fixes);
    reading.track = extendJudged(reading.track, final.points);
    reading.received = extendTrack<Fix>(reading.received, fixes, maxGapOf(recording));
    reading.leftOut = [...reading.leftOut, ...final.leftOut];
    reading.moved = [...reading.moved, ...final.moved];
    reading.runs = [...reading.runs, ...final.runs];
    reading.fixes += fixes.length;
    reading.last = fixes.at(-1);
  }
  return undefined;
}
