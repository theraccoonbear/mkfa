import type { LatLon } from '@mkfa/core';
import {
  applyCorrections,
  type Corrections,
  type FoundPlace,
  mapsAddressOf,
  type MatchResult,
  type PlaceDraft,
  type PlaceKind,
  readSharedPlace,
} from '@mkfa/core/saved-places';
import { requireOptionalNativeModule } from 'expo';

/** What one source knows about a place. */
export interface Fact {
  /**
   * `address`: the address in Google Maps itself, as of a dropped pin. `map`: the map of mkfa.
   * `user`: a point that was held on that map, and what was said about it. `data`: the match in the
   * data of the app. `name`: the words of the name. Only a lookup writes the last two (ADR-1211).
   * `correction`: what the user said instead (ADR-1213).
   */
  readonly source: string;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly address: string | null;
  readonly kinds: readonly string[] | null;
}

export interface StoredList {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  /** When the export was made, where that is known. */
  readonly exportedAt: number | null;
  readonly places: number;
  readonly origin: 'export' | 'share' | 'mkfa';
}

export interface StoredPlace {
  /** The same in each list that the place is in. */
  readonly id: number;
  readonly title: string | null;
  readonly note: string | null;
  readonly url: string | null;
  readonly tags: readonly string[];
  readonly comment: string | null;
  /** What became of looking for its kind and position (`MatchResult`); null before that was tried. */
  readonly lookup: string | null;
  /** What it may be, the best first; with `matched`, the first is the place. */
  readonly candidates: readonly StoredCandidate[];
  /** All of these are with the corrections. */
  readonly facts: readonly Fact[];
  /** What was shared from Google Maps, as it came. */
  readonly text: string | null;
  readonly corrections: Corrections;
  /** What the lookup found, whatever was said about it. */
  readonly offered: readonly StoredCandidate[];
}

/** One thing that the user says, or takes back. */
export interface Correction {
  readonly place: number;
  readonly field: keyof Corrections;
  /** Undefined brings back what was found. */
  readonly value: Corrections[keyof Corrections] | undefined;
}

/** A place on the map of mkfa. */
export interface Spot {
  readonly source: 'map' | 'user';
  /** A held point has none at first. */
  readonly name?: string | undefined;
  readonly kinds: readonly PlaceKind[];
  readonly position: LatLon;
}

export type StoredCandidate = FoundPlace;

/** What a place is looked up by. */
export interface PlaceToLookUp {
  readonly id: number;
  readonly name: string | null;
  readonly cellId: string | null;
  readonly facts: readonly Fact[];
  /** What the last result was made with; null before there was one. */
  readonly version: string | null;
}

export interface Lookup {
  readonly place: number;
  readonly state: MatchResult;
  readonly version: string;
  readonly confidence: number | null;
  readonly candidates: readonly StoredCandidate[];
  /** From `data` or `name`. */
  readonly facts: readonly Fact[];
}

export interface NewList {
  readonly name: string;
  readonly description?: string | undefined;
  readonly exportedAt?: number | undefined;
  /** The stored list whose places from exports these replace. */
  readonly replaces?: number | undefined;
  readonly places: readonly PlaceDraft[];
}

export interface ExportFile {
  /** Without its folder and ".csv". */
  readonly name: string | null;
  readonly text: string;
  readonly time: number | null;
}

/** Lists and places on this device (ADR-1210). Nothing here makes a request. */
export interface SavedPlaces {
  /** Whether a file from another app is an archive or CSV. */
  isExport(uri: string): Promise<boolean>;
  /** The CSV files in an archive, or the one that the address leads to. */
  readExport(
    uri: string,
  ): Promise<{ readonly files: readonly ExportFile[] } | { readonly fault: 'damaged' | 'large' }>;
  lists(): Promise<{ readonly lists: readonly StoredList[]; readonly damagedFiles: number }>;
  places(list: number): Promise<readonly StoredPlace[]>;
  /** All of them or none. Returns their ids in order. */
  add(lists: readonly NewList[]): Promise<readonly number[]>;
  /** Removes the list, and the places that are in no other. */
  remove(list: number): Promise<void>;
  /** Removes everything that came from exports. */
  removeImported(): Promise<void>;
  /** Makes an empty list of mkfa's own, and returns its id. */
  make(name: string): Promise<number>;
  /** Not for a list of an export: the next one finds it by its name. */
  rename(list: number, name: string): Promise<void>;
  /** The id of a named place of the map that was saved before. */
  savedAt(spot: Spot): Promise<number | null>;
  /** The lists that a place is in. */
  listsWith(place: number): Promise<readonly number[]>;
  /** Puts it into a list, as a new place without an id. Returns the id of the place. */
  save(list: number, place: number | null, spot: Spot): Promise<number>;
  /** Says anew what a saved one is. */
  correct(place: number, spot: Spot): Promise<void>;
  /** All of them or none. Nothing else about the places changes. */
  setCorrections(corrections: readonly Correction[]): Promise<void>;
  takeOut(list: number, place: number): Promise<void>;
  /** Takes that back. */
  putBack(list: number, place: number): Promise<void>;
  /** Whether Android's share sheet may show the lists. Null where it cannot. */
  areShareTargets(): Promise<boolean | null>;
  setShareTargets(on: boolean): Promise<void>;
}

/** The same store for the lookup of kinds and positions. */
export interface LookupStore {
  /** The places that are in a list. */
  toLookUp(): Promise<readonly PlaceToLookUp[]>;
  /** In the place of earlier results. Nothing else about a place changes. */
  storeLookups(lookups: readonly Lookup[]): Promise<void>;
}

type Text<T, K extends keyof T> = Omit<T, K> & { readonly [key in K]: string | null };
type WithText<T> = Omit<T, 'facts'> & { readonly facts: readonly Text<Fact, 'kinds'>[] };
/** Lists within a row are JSON. */
type Native = Omit<
  SavedPlaces,
  'places' | 'add' | 'savedAt' | 'save' | 'correct' | 'setCorrections'
> & {
  places(
    list: number,
  ): Promise<
    readonly (WithText<
      Text<Omit<StoredPlace, 'corrections' | 'offered'>, 'tags' | 'candidates'>
    > & { readonly corrections: Readonly<Record<string, string>> })[]
  >;
  correct(
    corrections: readonly {
      readonly place: number;
      readonly field: string;
      readonly value: string | null;
    }[],
  ): Promise<void>;
  toLookUp(): Promise<readonly WithText<PlaceToLookUp>[]>;
  storeLookups(lookups: readonly WithText<Text<Lookup, 'candidates'>>[]): Promise<void>;
  add(lists: readonly object[]): Promise<readonly number[]>;
  savedAt(name: string, lat: number, lon: number): Promise<number | null>;
  save(list: number, id: number | null, place: object): Promise<number>;
  /** Shared places that no name is known of. */
  unread(): Promise<readonly { readonly place: number; readonly text: string }[]>;
  describe(place: number, known: object): Promise<void>;
};

const native = requireOptionalNativeModule<Native>('MkfaSavedPlaces');
const strings = (json: string | null) => (json === null ? null : (JSON.parse(json) as string[]));

const readFacts = (facts: readonly Text<Fact, 'kinds'>[]) =>
  facts.map((fact) => ({ ...fact, kinds: strings(fact.kinds) }));

const factsOf = (position?: LatLon) => (position ? [{ source: 'address', ...position }] : []);

const placeOf = ({ source, name, kinds, position }: Spot) => ({
  name,
  url: mapsAddressOf(position),
  facts: [{ source, ...position, kinds: kinds.length > 0 ? JSON.stringify(kinds) : null }],
});

/**
 * Reads what has been shared since the last time: that is stored without the app's JavaScript
 * (ADR-1215). Texts without a name are read each time, so that a better reader gets them too.
 */
async function readShared(store: Native): Promise<void> {
  for (const { place, text } of await store.unread()) {
    const { name, cellId, cid, position } = readSharedPlace(text);
    if (name ?? cellId ?? cid ?? position) {
      await store.describe(place, { name, cellId, cid, facts: factsOf(position) });
    }
  }
}

/** Only Android has it. */
export const savedPlaces: SavedPlaces | undefined = native
  ? {
      isExport: (uri) => native.isExport(uri),
      readExport: (uri) => native.readExport(uri),
      lists: () => native.lists(),
      places: async (list) =>
        (await readShared(native).then(() => native.places(list))).map((place) => {
          const offered = JSON.parse(place.candidates ?? '[]') as StoredCandidate[];
          const corrections = Object.fromEntries(
            Object.entries(place.corrections).map(([field, value]) => [field, JSON.parse(value)]),
          ) as Corrections;
          const found = { ...place, candidates: offered, facts: readFacts(place.facts) };
          return {
            ...{ ...place, tags: strings(place.tags) ?? [], corrections, offered },
            ...applyCorrections(found, corrections),
          };
        }),
      add: (lists) =>
        native.add(
          lists.map((list) => ({
            ...list,
            places: list.places.map(({ position, tags, ...place }) => ({
              ...place,
              tags: tags.length > 0 ? JSON.stringify(tags) : null,
              facts: factsOf(position),
            })),
          })),
        ),
      remove: (list) => native.remove(list),
      removeImported: () => native.removeImported(),
      make: (name) => native.make(name),
      rename: (list, name) => native.rename(list, name),
      savedAt: async ({ source, name, position: { lat, lon } }) =>
        source === 'map' && name !== undefined ? native.savedAt(name, lat, lon) : null,
      listsWith: (place) => native.listsWith(place),
      save: (list, id, spot) => native.save(list, id, placeOf(spot)),
      correct: (place, spot) => native.describe(place, placeOf(spot)),
      setCorrections: (corrections) =>
        native.correct(
          corrections.map(({ value, ...rest }) => ({
            ...{ ...rest, value: value === undefined ? null : JSON.stringify(value) },
          })),
        ),
      takeOut: (list, place) => native.takeOut(list, place),
      putBack: (list, place) => native.putBack(list, place),
      areShareTargets: () => native.areShareTargets(),
      setShareTargets: (on) => native.setShareTargets(on),
    }
  : undefined;

export const lookups: LookupStore | undefined = native
  ? {
      toLookUp: async () =>
        (await readShared(native).then(() => native.toLookUp())).map((place) => ({
          ...place,
          facts: readFacts(place.facts),
        })),
      storeLookups: (lookups) =>
        native.storeLookups(
          lookups.map((lookup) => ({
            ...lookup,
            candidates: JSON.stringify(lookup.candidates),
            facts: lookup.facts.map((fact) => ({
              ...fact,
              kinds: fact.kinds && JSON.stringify(fact.kinds),
            })),
          })),
        ),
    }
  : undefined;
