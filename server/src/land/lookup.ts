import type { LatLon } from '@mkfa/core';
import type { FastifyBaseLogger } from 'fastify';
import { ExpiringCache } from '../expiring-cache.ts';
import type { LandSource, SourceAnswer } from './source.ts';

/** Under the time that the server gives open requests at shutdown. */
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
}

/** Asks every source that covers the point; one that fails does not affect the others. */
export function landLookup(
  sources: readonly LandSource[],
  log: FastifyBaseLogger,
  { now = Date.now, timeoutMs = TIMEOUT_MS }: LookupOptions = {},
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
              () => source.lookup(at, AbortSignal.timeout(timeoutMs)),
              ({ records }) => records.length <= MAX_CACHED_RECORDS,
            );
            if (answer.records.length > 0) return { id, name, status: 'match', ...answer };
            const { date, attribution } = answer;
            return { id, name, status: 'unknown', date, attribution };
          } catch (err) {
            log.warn({ source: id, err }, 'land source failed');
            return { id, name, status: 'failed' };
          }
        }),
    );
  };
}
