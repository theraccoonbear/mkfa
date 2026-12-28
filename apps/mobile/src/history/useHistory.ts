import { useEffect, useState } from 'react';
import { recorder, type FinishedRecording, type Recordings } from '../../modules/recorder';
import { currentVersion, summarize } from './summary';

interface History {
  readonly list?: readonly FinishedRecording[];
  /** Whether a recording is running, paused or interrupted. */
  readonly unfinished?: boolean;
  /** Whether earlier recordings are in a damaged file that is kept. */
  readonly damaged?: boolean;
  readonly failed?: boolean;
}

/**
 * The finished recordings, read again whenever `active` becomes true. While it
 * is, summaries that are missing or made by another calculation are replaced
 * one by one. Errors are dropped: nothing about a recording belongs in a log.
 */
export function useHistory(source: Recordings, active: boolean): History {
  const [history, setHistory] = useState<History>({});

  useEffect(() => {
    if (!active) return;
    let stopped = false;

    const update = async (id: number) => {
      const summary = await summarize(source, id, () => stopped);
      if (!summary || stopped) return;
      setHistory(({ list = [], ...rest }) => ({
        ...rest,
        list: list.map((recording) =>
          recording.id === id ? { ...recording, summary } : recording,
        ),
      }));
      await source.saveSummary(id, summary);
    };

    const load = async () => {
      let list: readonly FinishedRecording[];
      try {
        list = await source.finished();
        const state =
          source === recorder && recorder.available ? await recorder.state() : undefined;
        const unfinished = state !== undefined && state.status !== 'idle';
        if (!stopped) setHistory({ list, unfinished, damaged: !!state?.damagedFiles });
      } catch {
        if (!stopped) setHistory({ failed: true });
        return;
      }
      for (const { id, summary } of list) {
        if (stopped) return;
        // One that fails is tried again the next time, and does not hold up the others.
        if (summary?.version !== currentVersion()) await update(id).catch(() => undefined);
      }
    };
    void load();
    return () => {
      stopped = true;
    };
  }, [source, active]);

  return history;
}
