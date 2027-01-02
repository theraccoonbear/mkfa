import type { LatLon } from '@mkfa/core';
import {
  mapsAddressOf,
  type PlaceDraft,
  type PlaceKind,
  readSharedPlace,
} from '@mkfa/core/saved-places';
import { requireOptionalNativeModule } from 'expo';

/** What one source knows about a place. */
export interface Fact {
  /**
   * `address`: the address in Google Maps itself, as of a dropped pin. `map`: the map of mkfa.
   * `user`: a point that was held on that map, and what was said about it.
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
  /** What became of looking for its kind and position; null before that was tried (#209). */
  readonly lookup: string | null;
  readonly facts: readonly Fact[];
  /** What was shared from Google Maps, as it came. */
  readonly text: string | null;
}

/** A place on the map of mkfa. */
export interface Spot {
  readonly source: 'map' | 'user';
  /** A held point has none at first. */
  readonly name?: string | undefined;
  readonly kinds: readonly PlaceKind[];
  readonly position: LatLon;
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
  takeOut(list: number, place: number): Promise<void>;
  /** Takes that back. */
  putBack(list: number, place: number): Promise<void>;
  /** Whether Android's share sheet may show the lists. Null where it cannot. */
  areShareTargets(): Promise<boolean | null>;
  setShareTargets(on: boolean): Promise<void>;
}

type Text<T, K extends keyof T> = Omit<T, K> & { readonly [key in K]: string | null };
/** Lists within a row are JSON. */
type Native = Omit<SavedPlaces, 'places' | 'add' | 'savedAt' | 'save' | 'correct'> & {
  places(
    list: number,
  ): Promise<
    readonly (Omit<Text<StoredPlace, 'tags'>, 'facts'> & { facts: Text<Fact, 'kinds'>[] })[]
  >;
  add(lists: readonly object[]): Promise<readonly number[]>;
  savedAt(name: string, lat: number, lon: number): Promise<number | null>;
  save(list: number, id: number | null, place: object): Promise<number>;
  /** Shared places that no name is known of. */
  unread(): Promise<readonly { readonly place: number; readonly text: string }[]>;
  describe(place: number, known: object): Promise<void>;
};

const native = requireOptionalNativeModule<Native>('MkfaSavedPlaces');
const strings = (json: string | null) => (json === null ? null : (JSON.parse(json) as string[]));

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
        (await readShared(native).then(() => native.places(list))).map((place) => ({
          ...place,
          tags: strings(place.tags) ?? [],
          facts: place.facts.map((fact) => ({ ...fact, kinds: strings(fact.kinds) })),
        })),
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
      takeOut: (list, place) => native.takeOut(list, place),
      putBack: (list, place) => native.putBack(list, place),
      areShareTargets: () => native.areShareTargets(),
      setShareTargets: (on) => native.setShareTargets(on),
    }
  : undefined;
