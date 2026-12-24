import { EMPTY_TRACK, extendTrack, type Track } from '@mkfa/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { recorder, type Fix, type RecorderState, type Recording } from '../../modules/recorder';

const REFRESH_MS = 1000;

/** A recording with as many of its fixes as have been read. */
export interface Shown {
  readonly recording: Recording;
  readonly track: Track<Fix>;
  readonly last: Fix | undefined;
}

interface View {
  readonly state?: RecorderState;
  readonly shown?: Shown | undefined;
  readonly now: number;
}

async function read(recording: Recording, before: Shown | undefined): Promise<Shown> {
  let { track, last } =
    before?.recording.id === recording.id ? before : { track: EMPTY_TRACK, last: undefined };
  for (;;) {
    const fixes = await recorder.fixes(recording.id, last?.id ?? 0);
    if (fixes.length === 0) return { recording, track, last };
    track = extendTrack<Fix>(track, fixes);
    last = fixes.at(-1);
  }
}

/**
 * Follows the recorder while the app is in front, by reading what it has
 * stored. `act` runs an action between two reads. `show` selects a finished
 * recording, which is seen while none is unfinished.
 */
export function useRecording() {
  const [view, setView] = useState<View>({ now: 0 });
  const [failed, setFailed] = useState(false);
  const selected = useRef<Recording | undefined>(undefined);
  const shown = useRef<Shown | undefined>(undefined);
  const queue = useRef(Promise.resolve());

  const act = useCallback((action?: () => Promise<void>) => {
    queue.current = queue.current.then(async () => {
      try {
        await action?.();
        const state = await recorder.state();
        const recording = state.recording ?? selected.current;
        shown.current = recording && (await read(recording, shown.current));
        setView({ state, shown: shown.current, now: Date.now() });
        setFailed(false);
      } catch {
        // The error itself is dropped: nothing about a recording belongs in a log.
        setFailed(true);
      }
    });
    return queue.current;
  }, []);

  const show = useCallback((recording: Recording | null) => {
    selected.current = recording ?? undefined;
  }, []);

  useEffect(() => {
    let busy = false;
    const refresh = async () => {
      if (busy || AppState.currentState === 'background') return;
      busy = true;
      await act();
      busy = false;
    };
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    const subscription = AppState.addEventListener('change', () => void refresh());
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [act]);

  return { ...view, failed, act, show };
}
