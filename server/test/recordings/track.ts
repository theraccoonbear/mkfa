import type { FixPiece, SyncedRecording, SyncedSegment } from '@mkfa/core';

// Synthetic recordings: a walk that never took place, beginning in Devil's Lake
// State Park, Wisconsin. No values are imported, because the stack test runs
// this from the bare node image.

/** In 2001, so that no log line of today can hold one of the times by chance. */
export const START = Date.UTC(2001, 0, 1);
/**
 * Finds any position or time of these recordings. A duration in a log line has
 * as many digits, so only a whole number counts as a time, and a position has six
 * digits in common with all others here.
 */
export const TRACES = /(?<!\d)(43\.4187|89\.7454)|(?<![\d.])9783\d{8}(?!\d)/;

const PIECE = 1000;

/** The same numbers for the same seed (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** One fix a second. Every third segment was cut off, and every field is missing now and then. */
export function walk(
  segmentFixes: readonly number[],
  seed = 1,
): { recording: SyncedRecording; pieces: FixPiece[] } {
  const next = random(seed);
  const segments: SyncedSegment[] = [];
  const fixes: (number | null)[][] = [];
  let time = START;
  for (const [i, count] of segmentFixes.entries()) {
    const startedAt = time + 137;
    for (let k = 0; k < count; k += 1) {
      time += 1000;
      const maybe = (value: number) => (next() < 0.05 ? null : value);
      // the receiver measures these as 32-bit floats
      const float = (value: number) => maybe(Math.fround(value));
      fixes.push([
        time,
        43.4187 + next() * 0.0001,
        -89.7454 - next() * 0.0001,
        float(3 + next()),
        maybe(260 + next()),
        float(5 + next()),
        float(1.4 + next()),
        float(next()),
      ]);
    }
    segments.push({
      cause: i === 0 ? 'START' : i % 3 === 0 ? 'RESTART' : 'RESUME',
      startedAt,
      endedAt: i % 3 === 2 ? null : time + 211,
      fixes: count,
    });
    time += 60_000;
  }
  const pieces: FixPiece[] = [];
  for (let from = 0; from < fixes.length; from += PIECE) {
    const part = fixes.slice(from, from + PIECE);
    const field = (index: number) => part.map((fix) => fix[index] ?? null);
    pieces.push({
      time: field(0) as number[],
      lat: field(1) as number[],
      lon: field(2) as number[],
      accuracy: field(3),
      altitude: field(4),
      altitudeAccuracy: field(5),
      speed: field(6),
      speedAccuracy: field(7),
    });
  }
  return { recording: { startedAt: START + 137, endedAt: time, segments }, pieces };
}
