import type { Recording } from '../../modules/recorder';

/**
 * Milliseconds the recording lasted, pauses left out. Time lost to an
 * interruption counts: a segment that was cut off lasts until the next one
 * begins. `now` ends the segment that is still running.
 */
export function elapsedMs({ segments, endedAt }: Recording, now: number): number {
  return segments.reduce((total, segment, i) => {
    const end = segment.endedAt ?? segments[i + 1]?.startedAt ?? endedAt ?? now;
    return total + Math.max(0, end - segment.startedAt);
  }, 0);
}

export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}
