import type { LatLon } from '@mkfa/core';
import type { Corrections } from '@mkfa/core/saved-places';
import { rememberPlace } from '../land/lastPlace';
import { shared } from './shared';
import type { Correction, SavedPlaces, StoredCandidate, StoredPlace } from './store';

export type Correctable = Omit<StoredPlace, 'note' | 'tags' | 'comment' | 'url'>;
/** What to say about a place. A field that is there and undefined is taken back. */
export type Patch = { readonly [K in keyof Corrections]?: Corrections[K] | undefined };

interface Last {
  /** Goes up with every change, so that what is shown is read again. */
  readonly times: number;
  readonly said?: string | undefined;
  readonly undo?: readonly Correction[] | undefined;
}
const last = shared<Last>({ times: 0 });
/** The last correction, until something else is done. */
export const useCorrected = last.use;
export function forgetCorrected() {
  const { times, said } = last.get();
  if (said !== undefined) last.set({ times });
}

async function write(
  store: SavedPlaces,
  corrections: readonly Correction[],
  said: string,
  undo?: readonly Correction[],
) {
  const { times } = last.get();
  try {
    await store.setCorrections(corrections);
    last.set({ times: times + 1, said, undo });
  } catch {
    // The error is dropped: nothing about a place belongs in a log.
    last.set({ times, said: 'That did not work. Is the storage full?' });
  }
}

/** Says the same about one or several places. `undoLast` brings back what was said before. */
export function correct(
  store: SavedPlaces,
  places: readonly Pick<Correctable, 'id' | 'corrections'>[],
  patch: Patch,
  said: string,
): Promise<void> {
  const fields = Object.keys(patch) as (keyof Patch)[];
  const with_ = (valueOf: (place: (typeof places)[number], field: keyof Patch) => unknown) =>
    places.flatMap((place) =>
      fields.map((field) => ({
        ...{ place: place.id, field, value: valueOf(place, field) as Correction['value'] },
      })),
    );
  return write(
    store,
    with_((_, field) => patch[field]),
    said,
    with_(({ corrections }, field) => corrections[field]),
  );
}

export async function undoLast(store: SavedPlaces): Promise<void> {
  const { undo } = last.get();
  if (undo) await write(store, undo, 'It is as it was before.');
}

/** A place whose position is being looked for on the map. */
export interface Placing {
  readonly place: Correctable;
  /** Where to begin. */
  readonly at?: LatLon | undefined;
  /** The place of the data that is being looked at. */
  readonly candidate?: StoredCandidate | undefined;
  /** Leads back to where it was started. */
  readonly back: () => void;
}
const placing = shared<Placing | undefined>(undefined);
export const usePlacing = placing.use;
export const stopPlacing = () => placing.set(undefined);
export function startPlacing(next: Placing) {
  // A map that is not there yet begins at the last place.
  if (next.at) rememberPlace({ ...next.at, zoom: 15 });
  placing.set(next);
}
