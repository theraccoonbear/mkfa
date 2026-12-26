import type { LatLon } from '../latlon.ts';
import { ExpiringCache } from './expiring-cache.ts';
import type { LandSource, SourceAnswer } from './source.ts';

/** Under the time that the server gives open requests at shutdown (server/src/main.ts). */
const TIMEOUT_MS = 6000;
const MAX_CACHED_ANSWERS = 1000;
/** Larger answers are rare and are asked for again, so that the cache stays small. */
const MAX_CACHED_RECORDS = 20;

export type SourceResult = { readonly id: string; readonly name: string } & (
  | ({ readonly status: 'match' } & SourceAnswer)
  | { readonly status: 'unknown'; readonly date: string; readonly attribution: string }
  | { readonly status: 'failed' }
);

export interface LookupOptions {
  readonly now?: () => number;
  readonly timeoutMs?: number;
  /** The error can quote the position, so it needs care before it is logged. */
  readonly onFailure?: (sourceId: string, error: unknown) => void;
}

/** Asks every source that covers the point; one that fails does not affect the others. */
export function landLookup(
  sources: readonly LandSource[],
  { now = Date.now, timeoutMs = TIMEOUT_MS, onFailure }: LookupOptions = {},
): (point: LatLon) => Promise<SourceResult[]> {
  const asked = sources.map((source) => ({
    source,
    cache: new ExpiringCache<SourceAnswer>(source.cacheMs, MAX_CACHED_ANSWERS, now),
  }));
  return (point) => {
    // About a metre: finer than any GPS fix, and the cache and the source see the same point.
    const at = { lat: Number(point.lat.toFixed(5)), lon: Number(point.lon.toFixed(5)) };
    return Promise.all(
      asked
        .filter(({ source }) => source.covers(at))
        .map(async ({ source, cache }): Promise<SourceResult> => {
          const { id, name } = source;
          try {
            const answer = await cache.get(
              `${at.lat},${at.lon}`,
              () => inTime(timeoutMs, (signal) => source.lookup(at, signal)),
              ({ records }) => records.length <= MAX_CACHED_RECORDS,
            );
            if (answer.records.length > 0) return { id, name, status: 'match', ...answer };
            const { date, attribution } = answer;
            return { id, name, status: 'unknown', date, attribution };
          } catch (err) {
            onFailure?.(id, err);
            return { id, name, status: 'failed' };
          }
        }),
    );
  };
}

/** AbortSignal.timeout, which React Native does not have. */
async function inTime<T>(ms: number, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await ask(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}
