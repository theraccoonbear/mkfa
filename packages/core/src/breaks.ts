import type { SEGMENT_CAUSES } from './recording.ts';
import type { SegmentedPoint } from './track.ts';

/** A segment as the recorder keeps it. It has no end while it runs, and when it was cut off. */
export interface SegmentTimes {
  readonly id: number;
  readonly cause: (typeof SEGMENT_CAUSES)[number];
  readonly startedAt: number;
  readonly endedAt?: number;
}

/**
 * Where a recording is not connected (ADR-1160). `gap`: no position came for more than
 * MAX_GAP_MS. `pause`: by the user. `interruption`: the recorder was ended.
 */
export interface Break<P extends SegmentedPoint = SegmentedPoint> {
  readonly kind: 'gap' | 'pause' | 'interruption';
  /** The segment that goes on after it. */
  readonly segment: number;
  /** Unix times in milliseconds. A pause is between two taps, all others between two points. */
  readonly from: number;
  readonly to: number;
  /** The last point before it and the first after it, if there are any. */
  readonly before?: P;
  readonly after?: P;
}

/**
 * All breaks in the order of the recording. `stretches` are those of the points as received, by
 * extendTrack: the judged route also ends where a position jumps, which is no gap.
 */
export function breaksOf<P extends SegmentedPoint>(
  segments: readonly SegmentTimes[],
  stretches: readonly (readonly P[])[],
): Break<P>[] {
  const bySegment = new Map<number, (readonly P[])[]>();
  for (const stretch of stretches) {
    const segment = stretch[0]?.segment;
    if (segment === undefined) continue;
    const list = bySegment.get(segment);
    if (list) list.push(stretch);
    else bySegment.set(segment, [stretch]);
  }
  const breaks: Break<P>[] = [];
  let previous: SegmentTimes | undefined;
  let before: P | undefined;
  for (const segment of segments) {
    const own = bySegment.get(segment.id) ?? [];
    const first = own[0]?.[0];
    if (previous) {
      const pausedAt = segment.cause === 'RESUME' ? previous.endedAt : undefined;
      const paused = pausedAt !== undefined;
      const from = pausedAt ?? lastTime(bySegment, previous);
      const to = paused ? segment.startedAt : (first?.time ?? segment.startedAt);
      breaks.push({
        kind: paused ? 'pause' : 'interruption',
        segment: segment.id,
        from,
        to: Math.max(from, to),
        ...(before && { before }),
        ...(first && { after: first }),
      });
    }
    own.forEach((stretch, i) => {
      const last = own[i - 1]?.at(-1);
      const next = stretch[0];
      // A clock that was set back also begins a stretch.
      if (last && next && next.time > last.time) {
        breaks.push({
          kind: 'gap',
          segment: segment.id,
          from: last.time,
          to: next.time,
          before: last,
          after: next,
        });
      }
    });
    before = own.at(-1)?.at(-1) ?? before;
    previous = segment;
  }
  return breaks;
}

/** When a segment that was cut off was last heard of. */
const lastTime = (
  bySegment: ReadonlyMap<number, readonly (readonly SegmentedPoint[])[]>,
  { id, startedAt, endedAt }: SegmentTimes,
) => bySegment.get(id)?.at(-1)?.at(-1)?.time ?? endedAt ?? startedAt;
