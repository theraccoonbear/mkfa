import type { PlaceDraft } from '@mkfa/core/saved-places';
import { requireOptionalNativeModule } from 'expo';

/** What one source knows about a place. */
export interface Fact {
  /** `address`: the address in Google Maps itself, as of a dropped pin. */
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
}

type Text<T, K extends keyof T> = Omit<T, K> & { readonly [key in K]: string | null };
/** Lists within a row are JSON. */
type Native = Omit<SavedPlaces, 'places' | 'add'> & {
  places(
    list: number,
  ): Promise<
    readonly (Omit<Text<StoredPlace, 'tags'>, 'facts'> & { facts: Text<Fact, 'kinds'>[] })[]
  >;
  add(lists: readonly object[]): Promise<readonly number[]>;
};

const native = requireOptionalNativeModule<Native>('MkfaSavedPlaces');
const strings = (json: string | null) => (json === null ? null : (JSON.parse(json) as string[]));

/** Only Android has it. */
export const savedPlaces: SavedPlaces | undefined = native
  ? {
      isExport: (uri) => native.isExport(uri),
      readExport: (uri) => native.readExport(uri),
      lists: () => native.lists(),
      places: async (list) =>
        (await native.places(list)).map((place) => ({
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
              facts: position ? [{ source: 'address', ...position }] : [],
            })),
          })),
        ),
      remove: (list) => native.remove(list),
      removeImported: () => native.removeImported(),
    }
  : undefined;
