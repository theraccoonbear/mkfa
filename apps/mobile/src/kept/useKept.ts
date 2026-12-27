import type { LatLon } from '@mkfa/core';
import type { StyleSpecification } from 'maplibre-gl';
import { useSyncExternalStore } from 'react';
import { contains, covers, type Box } from './area';
import { kept } from './kept';
import type { KeptMap } from './types';

export const useKept = (): readonly KeptMap[] => useSyncExternalStore(kept.subscribe, kept.maps);

/** What a map shows. Only the centre is known before it is on the screen. */
export interface Shown {
  readonly centre: LatLon;
  readonly box?: Box;
  readonly zoom?: number;
}

export interface Found {
  readonly style: StyleSpecification;
  /** Whether nothing of the view is missing. */
  readonly whole: boolean;
}

/** The kept map for a view: one around its centre, best of all one that has all of it. */
export function keptFor(
  { centre, box, zoom }: Shown,
  maps: readonly KeptMap[] = kept.maps(),
): Found | undefined {
  const around = maps.filter((map) => map.state === 'kept' && contains(map.box, centre));
  const whole = (map: KeptMap) =>
    box === undefined || zoom === undefined || covers(map.box, box, zoom);
  const best = around.find(whole) ?? around[0];
  return best && { style: best.style, whole: whole(best) };
}
