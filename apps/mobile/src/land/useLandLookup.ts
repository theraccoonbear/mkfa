import type { LatLon } from '@mkfa/core';
import { landLookup, padUs, type SourceResult } from '@mkfa/core/land';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Longer than the backend's: the service took 12 s for one place on 2026-12-25. */
const TIMEOUT_MS = 30_000;
/** The backend's limit for one client (ADR-1008). */
const LIMIT = 30;
const LIMIT_MS = 60_000;

export type Land =
  | { readonly status: 'none' | 'asking' | 'limited' }
  | { readonly status: 'answered'; readonly result: SourceResult | undefined };

// Kept while the page is open, with its cache. Called through a function,
// because browsers refuse a fetch that is called as a method of something else.
const lookup = landLookup([padUs((input, init) => fetch(input, init))], { timeoutMs: TIMEOUT_MS });
let asked: number[] = [];

/** Asks PAD-US directly about one place at a time; a newer question replaces an older one. */
export function useLandLookup() {
  const [land, setLand] = useState<Land>({ status: 'none' });
  const newest = useRef(0);
  useEffect(
    () => () => {
      newest.current = -1;
    },
    [],
  );
  const ask = useCallback(async (place: LatLon) => {
    const question = ++newest.current;
    const now = Date.now();
    asked = asked.filter((time) => now - time < LIMIT_MS);
    if (asked.length >= LIMIT) return setLand({ status: 'limited' });
    asked.push(now);
    setLand({ status: 'asking' });
    const [result] = await lookup(place);
    if (question === newest.current) setLand({ status: 'answered', result });
  }, []);
  return { land, ask };
}
