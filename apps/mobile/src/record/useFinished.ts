import { useEffect, useState } from 'react';
import type { Recordings } from '../../modules/recorder';
import { type View, viewOf } from '../history/view';
import type { Shown } from './read';

interface Finished {
  readonly view?: View | undefined;
  /** It is not known yet what to show. */
  readonly pending: boolean;
}

/** What to show of a recording that is finished: only then is it known which parts were on foot (ADR-1168). */
export function useFinished(source: Recordings, shown: Shown | undefined): Finished {
  const finished = shown?.recording.endedAt === undefined ? undefined : shown;
  const [found, setFound] = useState<{ readonly of: Shown; readonly view?: View | undefined }>();
  useEffect(() => {
    if (!finished) return;
    let left = false;
    // An error is dropped: nothing about a recording belongs in a log. The route stays as it was.
    viewOf(source, finished, undefined, () => left).then(
      (view) => left || setFound({ of: finished, view }),
      () => left || setFound({ of: finished }),
    );
    return () => {
      left = true;
    };
  }, [source, finished]);
  if (!finished) return { pending: false };
  return found?.of === finished ? { view: found.view, pending: false } : { pending: true };
}
