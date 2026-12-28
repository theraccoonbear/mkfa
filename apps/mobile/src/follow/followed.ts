import { FollowedRoute, type LatLon } from '@mkfa/core';
import { useEffect, useSyncExternalStore } from 'react';
import type { Recording, Recordings } from '../../modules/recorder';
import { choiceOf } from '../history/choice';
import { isOnFoot, viewOf } from '../history/view';
import { read } from '../record/read';
import { readSetting, writeSetting } from '../setting';
import { nextTask } from '../turns';

const SETTING = 'followed-route';

/**
 * The recording whose route is followed. An id is used again after a deletion, and in the browser
 * the previews share their settings but not their recordings, so its start is kept too.
 */
type Choice = Pick<Recording, 'id' | 'startedAt'>;

export interface Followed {
  readonly stretches: readonly (readonly LatLon[])[];
  /** The same, prepared for the calculation. */
  readonly route: FollowedRoute;
}

interface State {
  readonly choice?: Choice;
  /** Missing until the recording has been read. */
  readonly followed?: Followed;
  /** The recording that was chosen has no route on foot, so nothing is followed (ADR-1168). */
  readonly refused?: true;
}

let state: State | undefined;
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const listener of listeners) listener();
}

function get(): State {
  if (!state) {
    const [id = 0, startedAt] = (readSetting(SETTING) ?? '').split(' ').map(Number);
    state = startedAt === undefined ? {} : { choice: { id, startedAt } };
  }
  return state;
}

export function follow({ id, startedAt }: Choice): void {
  writeSetting(SETTING, `${id} ${startedAt}`);
  set({ choice: { id, startedAt } });
}

export function stopFollowing(): void {
  writeSetting(SETTING, '');
  set({});
}

/** Reads the route anew if it is the followed one: what the user says of it has changed. */
export function reconsider({ id, startedAt }: Choice): void {
  const { choice } = get();
  if (choice?.id === id && choice.startedAt === startedAt) set({ choice: { id, startedAt } });
}

/** The route that is followed, read from the recordings when it is not there yet. */
export function useFollowed(source: Recordings): State {
  const now = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, get);
  const { choice } = now;
  useEffect(() => {
    if (!choice) return;
    let left = false;
    const gone = () => left || get().choice !== choice;
    const load = async () => {
      const recording = await source.find(choice.id);
      if (gone()) return;
      // It may have been deleted since it was read.
      if (recording?.startedAt !== choice.startedAt) return set({});
      if (get().followed) return;
      const shown = await read(source, recording, undefined, gone);
      const view = shown && (await viewOf(source, shown, choiceOf(recording), gone));
      await nextTask();
      if (!view || gone()) return;
      if (!isOnFoot(view.kind)) {
        writeSetting(SETTING, '');
        return set({ refused: true });
      }
      const { stretches } = view.track;
      set({ choice, followed: { stretches, route: new FollowedRoute(stretches) } });
    };
    // The error is dropped: nothing about a recording belongs in a log.
    load().catch(() => gone() || set({}));
    return () => {
      left = true;
    };
  }, [choice, source]);
  return now;
}
