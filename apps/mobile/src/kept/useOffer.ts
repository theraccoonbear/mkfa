import type { StyleSpecification } from 'maplibre-gl';
import { useEffect, useState } from 'react';
import { countTiles, estimate, MAX_ESTIMATE, MAX_TILES, type Box } from './area';
import { pinnedStyle, sampleSizes } from './pin';

/** Until the map has been still for so long, nothing is asked. */
const STILL_MS = 700;

/** What it would take to keep a box. */
export type Offer =
  | { readonly name: 'asking' | 'too large' | 'failed' }
  | { readonly name: 'size'; readonly bytes: number; readonly style: StyleSpecification };

const ASKING: Offer = { name: 'asking' };

/** `attempt` is raised to ask again. */
export function useOffer(box: Box | undefined, withLetters: boolean, attempt: number): Offer {
  const [answer, setAnswer] = useState<{ readonly key: string; readonly offer: Offer }>();
  const key = JSON.stringify([box, withLetters, attempt]);
  useEffect(() => {
    const [area]: [Box | null] = JSON.parse(key);
    if (!area || countTiles(area) > MAX_TILES) return;
    const left = new AbortController();
    const ask = async (): Promise<Offer> => {
      try {
        const style = await pinnedStyle();
        if (countTiles(area, style.sources) > MAX_TILES) return { name: 'too large' };
        const bytes = estimate(area, await sampleSizes(area, style, left.signal), withLetters);
        return bytes > MAX_ESTIMATE ? { name: 'too large' } : { name: 'size', bytes, style };
      } catch {
        return { name: 'failed' };
      }
    };
    const timer = setTimeout(async () => {
      const offer = await ask();
      if (!left.signal.aborted) setAnswer({ key, offer });
    }, STILL_MS);
    return () => {
      clearTimeout(timer);
      left.abort();
    };
  }, [key, withLetters]);
  if (!box || countTiles(box) > MAX_TILES) return { name: 'too large' };
  return answer?.key === key ? answer.offer : ASKING;
}
