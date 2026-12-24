import { createLogger } from '../src/log.ts';

/** A logger that keeps its lines, at the most verbose level. */
export function recordingLogger() {
  const lines: string[] = [];
  const log = createLogger('trace', { write: (line) => void lines.push(line) });
  return { log, lines, records: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>) };
}
