import type { LatLon, Steps } from '@mkfa/core';
import {
  hintOf,
  joinPlaceData,
  MATCHING_VERSION,
  matchPlace,
  placeFileVersion,
  prepareMatch,
  readPlaceFileInSteps,
  type PlaceData,
  type PlaceMatch,
  type PlaceToMatch,
} from '@mkfa/core/saved-places';
import { useSyncExternalStore } from 'react';
import { readPlaceFiles } from './data';
import { lookups, type Fact, type Lookup, type LookupStore, type PlaceToLookUp } from './store';

/** What the lookup is doing. `left`: places it has yet to look up. */
export type LookupState =
  { readonly state: 'idle' | 'failed' } | { readonly state: 'running'; readonly left: number };

/** How long JavaScript works at a stretch before taps and the screen have their turn, in ms. */
const STRETCH_MS = 16;
/** Results are stored this often, in ms, so that little is done again when the app is closed. */
const STORE_MS = 2000;
/** Degrees: places of the same square use the same part of the data, which is unpacked once. */
const SQUARE = 0.25;

/** Facts that only a lookup writes: they must not decide the next one. */
const FOUND: readonly string[] = ['data', 'name'];

function exactPosition(facts: readonly Fact[]): LatLon | undefined {
  const located = facts.flatMap(({ source, lat, lon }) =>
    FOUND.includes(source) || lat === null || lon === null ? [] : { source, lat, lon },
  );
  const best = located.find(({ source }) => source === 'user') ?? located[0];
  return best && { lat: best.lat, lon: best.lon };
}

function toMatch({ name, cellId, facts }: PlaceToLookUp): PlaceToMatch {
  return {
    name: name ?? '',
    position: exactPosition(facts),
    hint: cellId === null ? undefined : hintOf(cellId),
  };
}

/** Everything that decides the result, so that a place is looked up again when any of it changes. */
const versionOf = ({ name, position, hint }: PlaceToMatch, data: string) =>
  JSON.stringify([
    MATCHING_VERSION,
    data,
    name,
    position ? [position.lat, position.lon] : null,
    hint ? [hint.nearLat, hint.nearLon] : null,
  ]);

function resultOf(place: number, version: string, given: PlaceToMatch, match: PlaceMatch): Lookup {
  const { result, kinds, kindsFrom, candidates } = match;
  const found = given.position ? undefined : match.position;
  return {
    place,
    state: result,
    version,
    confidence: candidates[0]?.confidence ?? null,
    candidates: candidates.map(({ place: { name, kinds, lat, lon, source } }) => ({
      ...{ name, kinds, lat, lon },
      source: source ?? '',
    })),
    facts: kindsFrom
      ? [
          {
            source: kindsFrom,
            lat: found?.lat ?? null,
            lon: found?.lon ?? null,
            address: null,
            kinds,
          },
        ]
      : [],
  };
}

/** Near each other after one another, and those that are looked for everywhere, which takes long, last. */
function order({ position, hint }: PlaceToMatch): number {
  const at = position ?? (hint && { lat: hint.nearLat, lon: hint.nearLon });
  if (!at) return Infinity;
  return Math.floor(at.lat / SQUARE) * 10_000 + Math.floor(at.lon / SQUARE);
}

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Runs steps, and lets everything else have its turn in between. */
function stretches() {
  let since = Date.now();
  return async function run<T>(steps: Steps<T>): Promise<T> {
    for (;;) {
      if (Date.now() - since >= STRETCH_MS) {
        await pause();
        since = Date.now();
      }
      const { done, value } = steps.next();
      if (done) return value;
    }
  };
}

/** Looks up what is new or was looked up with other data, and stores the results (ADR-1211). */
async function lookUp(store: LookupStore, tell: (left: number) => void): Promise<void> {
  const places = await store.toLookUp();
  if (places.length === 0) return;
  const files = await readPlaceFiles();
  const dataVersion = files.map(placeFileVersion).join('+');
  const open = places
    .map((place) => {
      const given = toMatch(place);
      return { place, given, version: versionOf(given, dataVersion), order: order(given) };
    })
    .filter(({ place, version }) => place.version !== version)
    .sort((a, b) => (a.order === b.order ? 0 : a.order - b.order));
  if (open.length === 0) return;
  tell(open.length);
  const run = stretches();
  const parts: PlaceData[] = [];
  for (const file of files) parts.push(await run(readPlaceFileInSteps(file)));
  const data = joinPlaceData(parts);

  let results: Lookup[] = [];
  let storedAt = Date.now();
  for (const [i, { place, given, version }] of open.entries()) {
    await run(prepareMatch(given, data));
    results.push(resultOf(place.id, version, given, matchPlace(given, data)));
    if (Date.now() - storedAt < STORE_MS && i < open.length - 1) continue;
    await store.storeLookups(results);
    results = [];
    storedAt = Date.now();
    tell(open.length - 1 - i);
  }
}

const IDLE: LookupState = { state: 'idle' };
let state: LookupState = IDLE;
let working = false;
let again = false;
const listeners = new Set<() => void>();
function change(next: LookupState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Starts the lookup, or has the running one look for new places when it is done. */
export async function startLookup(store = lookups): Promise<void> {
  again = true;
  if (working || !store) return;
  working = true;
  let next = IDLE;
  try {
    while (again) {
      again = false;
      await lookUp(store, (left) => change({ state: 'running', left }));
    }
  } catch {
    // The error is dropped: nothing about a place belongs in a log. The next start tries again.
    next = { state: 'failed' };
  }
  working = false;
  change(next);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useLookup = (): LookupState => useSyncExternalStore(subscribe, () => state);
