import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { useEffect, useRef, type RefObject } from 'react';
import { bounds, circle } from '../geo';
import { rememberPlace, type View } from './lastPlace';
import { viewFor, viewOf, type Size } from './parcelView';
import type { Position } from './position';

const POSITION_ZOOM = 15;

/** What a map has to offer for its view to be changed. */
export interface Stage {
  /** Neither is known before the map is on the screen. */
  readonly size: () => Size | undefined;
  readonly view: () => View | undefined;
  readonly go: (view: View, animated: boolean) => void;
}

/**
 * Centres a new position, and moves the map for the parcels at the place asked about only where
 * they would not be seen. `byHand` is to be called when somebody moves the map.
 */
export function useView(
  stage: RefObject<Stage | null>,
  place: LatLon | undefined,
  position: Position | undefined,
  parcels: readonly Outline[],
) {
  /** The place for which the map has been moved, or was moved by hand while the answer was awaited. */
  const settled = useRef<LatLon>(undefined);
  const asked = useRef(place);

  useEffect(() => {
    const size = stage.current?.size();
    if (!position || !size) return;
    const view = viewOf(bounds(around(position)), size, 24, POSITION_ZOOM);
    stage.current?.go(view, false);
    rememberPlace(view);
  }, [stage, position]);

  useEffect(() => {
    asked.current = place;
    const [size, view] = [stage.current?.size(), stage.current?.view()];
    if (!size || !view || !place || parcels.length === 0 || settled.current === place) return;
    settled.current = place;
    // With the circle around the position, which is more than the parcel when it is rough.
    const also = place === position ? around(position) : [];
    const next = viewFor(parcels, place, also, view, size);
    if (next) stage.current?.go(next, true);
  }, [stage, place, position, parcels]);

  return { byHand: () => void (settled.current = asked.current) };
}

const around = (position: Position): LatLon[] =>
  circle(position, position.accuracy)
    .coordinates.flat()
    .map(([lon = 0, lat = 0]) => ({ lat, lon }));
