import type { LatLon } from '@mkfa/core';
import {
  landLookup,
  minnesotaParcels,
  padUs,
  wisconsinParcels,
  type SourceResult,
} from '@mkfa/core/land';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Longer than the backend's: PAD-US took 12 s for one place on 2026-12-25. */
const TIMEOUT_MS = 30_000;
/** The backend's limit for one client (ADR-1008). */
const LIMIT = 30;
const LIMIT_MS = 60_000;

export type Answer =
  SourceResult | { readonly id: string; readonly name: string; readonly status: 'asking' };

export type Land =
  | { readonly status: 'none' | 'limited' }
  /** One answer for each source that covers the place. */
  | { readonly status: 'asked'; readonly answers: readonly Answer[] };

// Kept while the page is open, with their caches, and one lookup for each source, so that none
// waits for another. Called through a function, because browsers refuse a fetch that is called as
// a method of something else.
const ask: typeof fetch = (input, init) => fetch(input, init);
const sources = [
  wisconsinParcels(ask, { outlines: true }),
  minnesotaParcels(ask, { outlines: true }),
  padUs(ask),
].map((source) => ({ source, lookup: landLookup([source], { timeoutMs: TIMEOUT_MS }) }));
let asked: number[] = [];

/** Asks the sources directly about one place at a time; a newer question replaces an older one. */
export function useLandLookup() {
  const [land, setLand] = useState<Land>({ status: 'none' });
  const newest = useRef(0);
  useEffect(
    () => () => {
      newest.current = -1;
    },
    [],
  );
  const ask = useCallback((place: LatLon) => {
    const question = ++newest.current;
    const now = Date.now();
    asked = asked.filter((time) => now - time < LIMIT_MS);
    if (asked.length >= LIMIT) return setLand({ status: 'limited' });
    asked.push(now);
    const covering = sources.filter(({ source }) => source.covers(place));
    let answers: readonly Answer[] = covering.map(({ source: { id, name } }) => ({
      id,
      name,
      status: 'asking',
    }));
    setLand({ status: 'asked', answers });
    for (const { source, lookup } of covering) {
      void lookup(place).then((results) => {
        if (question !== newest.current) return;
        answers = answers.flatMap((answer) => (answer.id === source.id ? results : [answer]));
        setLand({ status: 'asked', answers });
      });
    }
  }, []);
  return { land, ask };
}
