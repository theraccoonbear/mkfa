import type { LatLon } from '@mkfa/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sources, type Result } from './sources';

/** The backend's limit for one client (ADR-1008). */
const LIMIT = 30;
const LIMIT_MS = 60_000;

export type Answer =
  Result | { readonly id: string; readonly name: string; readonly status: 'asking' };

export type Land =
  | { readonly status: 'none' | 'limited' }
  /** One answer for each source that covers the place. */
  | { readonly status: 'asked'; readonly answers: readonly Answer[] };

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
  const clear = useCallback(() => {
    newest.current++;
    setLand({ status: 'none' });
  }, []);
  return { land, ask, clear };
}
