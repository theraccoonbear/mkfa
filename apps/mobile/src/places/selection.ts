import {
  crossPlaces,
  withinBox,
  type Box,
  type Choice,
  type Crossed,
} from '@mkfa/core/saved-places';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { readAll, type ListedPlace } from './allPlaces';
import { useLookup } from './lookup';
import type { SavedPlaces } from './store';

export type Unsure = Exclude<keyof Crossed<unknown>, 'found'>;
/** Places that the chosen kind says nothing about, each group counted and shown when asked for. */
export const UNSURE: readonly { readonly group: Unsure; readonly label: string }[] = [
  { group: 'suggested', label: 'Only a suggestion' },
  { group: 'unknown', label: 'Kind not known' },
  { group: 'outside', label: 'Outside Minnesota and Wisconsin' },
];

/** What was chosen about the saved places, for the list and the map alike (ADR-1212). */
interface Selection {
  readonly choice: Choice;
  readonly shown: ReadonlySet<Unsure>;
  /** Whether the list has only what is in the area of the map. */
  readonly onlyArea: boolean;
  readonly onMap: boolean;
}

/** Kept until the app ends, and nowhere else. */
function shared<T>(value: T) {
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const get = () => value;
  return {
    get,
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
    use: () => useSyncExternalStore(subscribe, get),
  };
}

const selection = shared<Selection>({
  choice: { lists: new Set(), listMode: 'any', kinds: new Set(), kindMode: 'any' },
  shown: new Set(),
  onlyArea: false,
  onMap: false,
});
/** Apart, because it changes whenever the map stops. */
const area = shared<Box | undefined>(undefined);

export const select = (change: Partial<Selection>) =>
  selection.set({ ...selection.get(), ...change });
export const useSelection = selection.use;
export const setArea = area.set;
/** The area that the map shows, or showed last. */
export const useArea = area.use;

/**
 * The saved places that fit the choice, with `within` only those there. `unplaced` is how many of
 * those to be shown have no exact position. Read again when a lookup ends, and for another `again`.
 */
export function useResult(
  store: SavedPlaces | undefined,
  wanted: boolean,
  within: Box | undefined,
  again?: unknown,
) {
  const [all, setAll] = useState<Awaited<ReturnType<typeof readAll>>>();
  const [failed, setFailed] = useState(false);
  const { choice, shown } = useSelection();
  const lookup = useLookup().state;
  useEffect(() => {
    if (!store || !wanted) return;
    let left = false;
    readAll(store).then(
      (read) => {
        if (left) return;
        setAll(read);
        setFailed(false);
        // A list may be gone since it was chosen.
        const { choice: before } = selection.get();
        const there = read.lists.map(({ id }) => id).filter((id) => before.lists.has(id));
        if (there.length < before.lists.size)
          select({ choice: { ...before, lists: new Set(there) } });
      },
      () => !left && setFailed(true),
    );
    return () => {
      left = true;
    };
  }, [store, wanted, lookup, again]);
  return useMemo(() => {
    const everywhere = crossPlaces(all?.places ?? [], choice);
    const groups = (['found', 'suggested', 'unknown', 'outside'] as const).map((group) => {
      const { inside, unplaced } = withinBox(everywhere[group], within ?? WORLD);
      const isShown = group === 'found' || shown.has(group);
      return {
        ...{ group, places: within ? inside : everywhere[group] },
        ...{ placed: isShown ? inside : [], unplaced: isShown ? unplaced.length : 0 },
      };
    });
    return {
      ...{ all, failed },
      crossed: Object.fromEntries(
        groups.map(({ group, places }) => [group, places]),
      ) as unknown as Crossed<ListedPlace>,
      /** Those to be shown that have an exact position. */
      placed: groups.flatMap(({ placed }) => placed),
      unplaced: groups.reduce((sum, { unplaced }) => sum + unplaced, 0),
    };
  }, [all, failed, choice, shown, within]);
}

const WORLD: Box = [-180, -90, 180, 90];
