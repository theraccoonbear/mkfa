import { EMPTY_TRACK, extendTrack, MAX_GAP_MS, type Track } from '@mkfa/core';
import type { Fix, Recording, Recordings } from '../../modules/recorder';

/** A recording with as many of its fixes as have been read. */
export interface Shown {
  readonly recording: Recording;
  readonly track: Track<Fix>;
  readonly last: Fix | undefined;
}

/** The longest time between two fixes of a segment that are connected (ADR-1042). */
export const maxGapOf = ({ imported }: Recording) => (imported ? Infinity : MAX_GAP_MS);

/** Reads the fixes that `before` does not have yet. */
export async function read(
  source: Recordings,
  recording: Recording,
  before: Shown | undefined,
): Promise<Shown> {
  let { track, last } =
    before?.recording.id === recording.id ? before : { track: EMPTY_TRACK, last: undefined };
  for (;;) {
    const fixes = await source.fixes(recording.id, last?.id ?? 0);
    if (fixes.length === 0) return { recording, track, last };
    track = extendTrack<Fix>(track, fixes, maxGapOf(recording));
    last = fixes.at(-1);
  }
}
