import type { Fix, Recording } from '../../modules/recorder';
import { build } from '../build';
import { system } from './files';

/**
 * Writes a finished recording as it is stored (ADR-1076), page by page: `add`
 * and `end` return the next part of the file.
 */
export function rawWriter({ startedAt, endedAt, segments }: Recording) {
  const head = JSON.stringify({
    format: 'mkfa-recording',
    version: 1,
    app: build,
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
  let before = `${head.slice(0, -1)},"fixes":[\n`;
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
