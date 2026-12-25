import { landLookup, minnesotaParcels, padUs, wisconsinParcels } from '@mkfa/core/land';

/** Longer than the backend's: PAD-US took 12 s for one place on 2026-12-25. */
const TIMEOUT_MS = 30_000;

// Kept while the page is open, with their caches, and one lookup for each source, so that none
// waits for another. Called through a function, because browsers refuse a fetch that is called as
// a method of something else.
const ask: typeof fetch = (input, init) => fetch(input, init);
const withLookup = (source: ReturnType<typeof padUs>) => ({
  source,
  lookup: landLookup([source], { timeoutMs: TIMEOUT_MS }),
});

export const parcelSources = [
  withLookup(wisconsinParcels(ask, { outlines: true })),
  withLookup(minnesotaParcels(ask, { outlines: true })),
];
export const sources = [...parcelSources, withLookup(padUs(ask))];
