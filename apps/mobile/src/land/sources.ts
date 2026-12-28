import type { LatLon } from '@mkfa/core';
import {
  landLookup,
  minnesotaParcels,
  minnesotaStatewideParcels,
  padUs,
  wisconsinParcels,
  type LandSource,
  type SourceResult,
} from '@mkfa/core/land';

/** Longer than the backend's: PAD-US took 12 s for one place on 2026-12-25. */
const TIMEOUT_MS = 30_000;

/** `offline`: the service could not be reached, which mostly is for want of a signal. */
export type Result = Exclude<SourceResult, { status: 'failed' }> | Failure;
type Failure = Extract<SourceResult, { status: 'failed' }> & { readonly offline?: boolean };

/** Kept while the page or the app is open, with its cache. One for each source, so that none waits. */
function withLookup(create: (ask: typeof fetch) => LandSource) {
  let reached = true;
  const source = create(async (input, init) => {
    try {
      const response = await fetch(input, {
        ...init,
        // As browsers do by themselves for a form, and Expo's fetch does not.
        headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      });
      reached = true;
      return response;
    } catch (error) {
      // Not when it was given up, because it took too long.
      reached = init?.signal?.aborted ?? false;
      throw error;
    }
  });
  const ask = landLookup([source], { timeoutMs: TIMEOUT_MS });
  const lookup = async (place: LatLon): Promise<Result[]> =>
    (await ask(place)).map((result) =>
      result.status === 'failed' ? { ...result, offline: !reached } : result,
    );
  return { source, lookup };
}

export const parcelSources = [
  withLookup((ask) => wisconsinParcels(ask, { outlines: true })),
  withLookup((ask) => minnesotaParcels(ask, { outlines: true })),
  withLookup((ask) => minnesotaStatewideParcels(ask, { outlines: true })),
];
export const sources = [...parcelSources, withLookup((ask) => padUs(ask))];
