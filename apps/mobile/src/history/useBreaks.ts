import { breaksOf, type Break, type LatLon, type SegmentedPoint } from '@mkfa/core';
import { useEffect, useMemo, useState } from 'react';
import type { RecorderEvent, Recordings } from '../../modules/recorder';
import type { Shown } from '../record/read';
import type { View } from './view';

/** So many gaps are listed and marked on the map before all of them are asked for (ADR-1160). */
export const FIRST_GAPS = 5;

const ALWAYS: View['times'] = [[-Infinity, Infinity]];

export interface Breaks {
  /** Those that are listed, in the order of the recording. */
  readonly listed: readonly Break[];
  /** How many gaps there are, also those that are not listed. */
  readonly gaps: number;
  /** Milliseconds of all gaps and interruptions, as far as they are in the duration. */
  readonly missing: number;
  /** Undefined until they are read; null when there are none. */
  readonly events: readonly RecorderEvent[] | null | undefined;
  readonly showAll: () => void;
}

/**
 * The breaks of a finished recording. A file does not say what its breaks were, so it has none.
 * `times` are those that are in the duration.
 */
export function useBreaks(
  source: Recordings,
  shown: Shown | undefined,
  times: View['times'] = ALWAYS,
): Breaks {
  const [all, setAll] = useState(false);
  const [events, setEvents] = useState<Breaks['events']>();
  const breaks = useMemo(
    () =>
      shown && !shown.recording.imported
        ? breaksOf(shown.recording.segments, shown.received.stretches)
        : [],
    [shown],
  );
  const id = shown?.recording.id;
  const needed = id !== undefined && breaks.some(({ kind }) => kind !== 'pause');

  useEffect(() => {
    if (!needed) return;
    let left = false;
    // An error is dropped: nothing about a recording belongs in a log.
    source.events(id).then(
      (read) => !left && setEvents(read),
      () => !left && setEvents(null),
    );
    return () => {
      left = true;
    };
  }, [source, id, needed]);

  return useMemo(() => {
    const gaps = breaks.filter(({ kind }) => kind === 'gap');
    const longest = new Set(
      gaps.length > FIRST_GAPS && !all
        ? [...gaps].sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, FIRST_GAPS)
        : gaps,
    );
    return {
      listed: breaks.filter((one) => one.kind !== 'gap' || longest.has(one)),
      gaps: gaps.length,
      missing: breaks.reduce(
        (sum, { kind, from, to }) =>
          kind === 'pause'
            ? sum
            : times.reduce(
                (ms, [start, end]) => ms + Math.max(0, Math.min(to, end) - Math.max(from, start)),
                sum,
              ),
        0,
      ),
      events,
      showAll: () => setAll(true),
    };
  }, [breaks, all, events, times]);
}

/**
 * Where the drawn line ends and begins again at each gap and interruption. The corrected line can
 * end a little before the last received position, or elsewhere.
 */
export function endsOnLine(
  breaks: readonly Break[],
  stretches: readonly (readonly SegmentedPoint[])[],
): LatLon[] {
  const firsts = stretches.flatMap((stretch) => stretch.slice(0, 1));
  const lasts = stretches.flatMap((stretch) => stretch.slice(-1));
  return breaks.flatMap(({ kind, from, to }) => {
    if (kind === 'pause') return [];
    const before = lasts.findLast(({ time }) => time <= from);
    const after = firsts.find(({ time }) => time >= to);
    return [before, after].filter((point) => point !== undefined);
  });
}
