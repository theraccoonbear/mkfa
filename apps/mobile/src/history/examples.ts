import type { ImportedRecording, LatLon } from '@mkfa/core';
import type { Fix, Recording, Recordings, Summary } from '../../modules/recorder';
import { syntheticRoute } from '../syntheticRoute';

const MINUTE = 60_000;
const FIX_INTERVAL = 5_000;
/** As many as the recorder gives at once. */
const FIXES_PER_READ = 2000;

/** A part of the made-up route, as fractions of it, walked between two minutes. */
interface Walk {
  readonly from: number;
  readonly to: number;
  readonly start: number;
  readonly end: number;
  /** Goes on after a loss of signal instead of a pause. */
  readonly sameSegment?: boolean;
}

function positionAt(fraction: number): LatLon {
  const index = fraction * (syntheticRoute.length - 1);
  const before = syntheticRoute[Math.floor(index)];
  const after = syntheticRoute[Math.ceil(index)];
  if (!before || !after) throw new RangeError('not on the route');
  const part = index % 1;
  return {
    lat: before.lat + (after.lat - before.lat) * part,
    lon: before.lon + (after.lon - before.lon) * part,
  };
}

function example(id: number, startedAt: number, walks: readonly Walk[]) {
  const segments: { id: number; startedAt: number; endedAt: number }[] = [];
  const fixes: Fix[] = [];
  for (const { from, to, start, end, sameSegment } of walks) {
    const endedAt = startedAt + end * MINUTE;
    const current = segments.at(-1);
    if (sameSegment && current) current.endedAt = endedAt;
    else segments.push({ id: segments.length + 1, startedAt: startedAt + start * MINUTE, endedAt });
    const duration = (end - start) * MINUTE;
    for (let time = 0; time <= duration; time += FIX_INTERVAL) {
      fixes.push({
        id: fixes.length + 1,
        segment: segments.length,
        time: startedAt + start * MINUTE + time,
        ...positionAt(from + ((to - from) * time) / duration),
      });
    }
  }
  const recording: Recording = {
    id,
    startedAt,
    endedAt: segments.at(-1)?.endedAt ?? startedAt,
    segments,
  };
  return { recording, fixes };
}

function fromFile(id: number, { startedAt, endedAt, segments, fixes }: ImportedRecording) {
  const recording: Recording = {
    id,
    startedAt,
    endedAt,
    imported: true,
    segments: segments.map((segment, i) => ({
      id: i + 1,
      startedAt: segment.startedAt,
      endedAt: segment.endedAt ?? endedAt,
    })),
  };
  const numbers = segments.flatMap((segment, i) => Array<number>(segment.fixes).fill(i + 1));
  return {
    recording,
    fixes: fixes.map((fix, i): Fix => ({ ...fix, id: i + 1, segment: numbers[i] ?? 0 })),
  };
}

/** In the local time of whoever looks. */
const at = (month: number, day: number, hour: number, minute: number) =>
  new Date(2026, month - 1, day, hour, minute).getTime();

/**
 * Made-up recordings for where nothing can be recorded, so that the screens can
 * be seen there. They live in memory, like those added from files: after a reload
 * a deleted example is back and an added recording is gone.
 */
export function createExamples(): Recordings {
  let all = [
    example(3, at(9, 12, 8, 5), [{ from: 0, to: 1, start: 0, end: 84 }]),
    example(2, at(8, 30, 17, 40), [
      { from: 0.1, to: 0.35, start: 0, end: 21 },
      { from: 0.35, to: 0.6, start: 40, end: 62 },
    ]),
    example(1, at(8, 2, 6, 55), [
      { from: 0.9, to: 0.6, start: 0, end: 26 },
      { from: 0.5, to: 0.2, start: 34, end: 59, sameSegment: true },
    ]),
  ];
  let lastId = all.length;
  const summaries = new Map<number, Summary>();
  const get = (id: number) => all.find(({ recording }) => recording.id === id);
  return {
    finished: async () =>
      all.map(({ recording: { id, startedAt, endedAt = startedAt } }) => {
        const summary = summaries.get(id);
        return { id, startedAt, endedAt, ...(summary && { summary }) };
      }),
    find: async (id) => get(id)?.recording ?? null,
    fixes: async (id, after) => get(id)?.fixes.slice(after, after + FIXES_PER_READ) ?? [],
    saveSummary: async (id, summary) => {
      summaries.set(id, summary);
    },
    add: async (recordings) => {
      const added = recordings.map((recording) => fromFile(++lastId, recording));
      all = [...all, ...added].sort((a, b) => b.recording.startedAt - a.recording.startedAt);
      return added.map(({ recording }) => recording.id);
    },
    remove: async (id) => {
      all = all.filter(({ recording }) => recording.id !== id);
    },
  };
}

export const examples = createExamples();
