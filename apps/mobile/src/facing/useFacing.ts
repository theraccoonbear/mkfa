import { FacingFollower, MAX_GAP_MS, type Facing, type LatLon } from '@mkfa/core';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { compass } from '../../modules/compass';

/** Which way the phone faces, for the few views that show it: it changes several times a second. */
export class FacingStore {
  #now: Facing | undefined;
  readonly #listeners = new Set<() => void>();

  readonly current = () => this.#now;
  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  set(next: Facing | undefined) {
    if (next === this.#now) return;
    this.#now = next;
    this.#listeners.forEach((listener) => listener());
  }
}

interface Fix extends LatLon {
  readonly id: number;
}

/**
 * Listens to the compass while `shown`, with the app in front and positions arriving. A position
 * counts as new when it comes, not by its time, since that is of another clock.
 */
export function useFacing(shown: boolean, fix: Fix | undefined, now: number): FacingStore {
  const [store] = useState(() => new FacingStore());
  const inFront = useInFront();
  const newest = useRef<{ id: number; at: number }>(undefined);
  // The first one that is seen can be old.
  if (fix && fix.id !== newest.current?.id) {
    newest.current = { id: fix.id, at: newest.current ? now : -Infinity };
  }
  const arriving = now - (newest.current?.at ?? -Infinity) < MAX_GAP_MS;
  // The field of the earth hardly changes within a tenth of a degree.
  const lat = fix && Math.round(fix.lat * 10) / 10;
  const lon = fix && Math.round(fix.lon * 10) / 10;
  const on = shown && inFront && arriving;

  useEffect(() => {
    if (!compass || !on || lat === undefined || lon === undefined) return;
    const field = compass.field(lat, lon, Date.now());
    const follower = new FacingFollower();
    const subscription = compass.addListener('reading', (reading) =>
      store.set(follower.next(reading, field)),
    );
    return () => {
      subscription.remove();
      store.set(undefined);
    };
  }, [on, lat, lon, store]);
  return store;
}

function useInFront(): boolean {
  const [inFront, setInFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setInFront(state !== 'background'),
    );
    return () => subscription.remove();
  }, []);
  return inFront;
}

export const useFacingNow = (store: FacingStore) =>
  useSyncExternalStore(store.subscribe, store.current);
