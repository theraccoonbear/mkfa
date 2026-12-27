import app from '../../app.json';
import type { Fix, RecorderEvent, Recording } from '../../modules/recorder';
import { system } from './files';

/**
 * Writes a finished recording as it is stored (ADR-1076), page by page: `add`
 * and `end` return the next part of the file. The events are left out when none
 * were noted, and null when they could not be read.
 */
export function rawWriter(
  { startedAt, endedAt, segments }: Recording,
  events?: readonly RecorderEvent[] | null,
) {
  const head = JSON.stringify({
    format: 'mkfa-recording',
    version: 1,
    app: {
      version: app.expo.version,
      // Set by the Makefile. Written with a dot, or the bundler does not fill it in.
      commit: process.env.EXPO_PUBLIC_MKFA_COMMIT || null,
    },
    system: system(),
    startedAt,
    endedAt: endedAt ?? null,
    segments: segments.map((segment) => ({
      id: segment.id,
      cause: segment.cause,
      startedAt: segment.startedAt,
      endedAt: segment.endedAt ?? null,
    })),
  });
  // One a line, like the fixes.
  const lines = events?.map((event) => `\n${JSON.stringify(event)}`);
  const noted = events === undefined ? '' : `,"events":${lines ? `[${lines.join(',')}]` : 'null'}`;
  let before = `${head.slice(0, -1)}${noted},"fixes":[\n`;
  let points = 0;
  let from = Infinity;
  let to = -Infinity;
  return {
    get points() {
      return points;
    },
    get times(): readonly [number, number] | undefined {
      return points > 0 ? [from, to] : undefined;
    },
    add(fixes: readonly Fix[]): string {
      let text = '';
      for (const fix of fixes) {
        text += before + JSON.stringify(fix);
        before = ',\n';
        points++;
        from = Math.min(from, fix.time);
        to = Math.max(to, fix.time);
      }
      return text;
    },
    end: () => (points > 0 ? '\n]}\n' : `${before}]}\n`),
  };
}
