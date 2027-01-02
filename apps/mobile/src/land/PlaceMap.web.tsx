import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { NavigationControl, type GeoJSONSource, type Map } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { createMap, setStyle, uncached } from '../browserMap';
import { MapNotice, NoSignal } from '../MapNotice';
import { useMapStyle } from '../useMapStyle';
import { lastPlace, OVERVIEW, rememberPlace, type View } from './lastPlace';
import type { Position } from './position';
import { placeLayers, placeShapes } from './shapes';
import { useView, type Stage } from './useView';
import { colours } from '../colours';

/** A second tap within this time is a double tap, which zooms. */
const DOUBLE_TAP_MS = 300;

const LABEL =
  'Map. The arrow keys move it, plus and minus zoom, and Enter asks about the place in the middle.';

/**
 * A map to move about in. A tap, or Enter, chooses a place. A new `position` is centred.
 * `parcels` are those at the place; the map moves for them only where they would not be seen.
 */
export function PlaceMap({
  place,
  position,
  parcels,
  choose,
}: {
  place: LatLon | undefined;
  position: Position | undefined;
  parcels: readonly Outline[];
  choose: (place: LatLon) => void;
  /** Places are saved on Android only. */
  chooseNamed?: unknown;
  hold?: unknown;
  saved?: unknown;
  openSaved?: unknown;
  show?: unknown;
  onArea?: unknown;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const shown = useRef(placeShapes(place, position, parcels));
  const chosen = useRef(choose);
  const [keyboard, setKeyboard] = useState(false);
  const { style, state, reports } = useMapStyle(uncached);

  const stage = useRef<Stage>({
    size() {
      const shown = map.current?.getContainer();
      return shown && { width: shown.clientWidth, height: shown.clientHeight };
    },
    view: () => (map.current ? viewOn(map.current) : undefined),
    go: ({ lat, lon, zoom }, animated) =>
      void map.current?.easeTo({ center: [lon, lat], zoom, animate: animated }),
  });

  useEffect(() => {
    chosen.current = choose;
  }, [choose]);

  useEffect(() => {
    if (!container.current) return;
    const last = lastPlace();
    const options = {
      container: container.current,
      ...(last ? { center: last, zoom: last.zoom } : { bounds: OVERVIEW }),
      locale: { 'Map.Title': LABEL },
    };
    const created = createMap(options, reports);
    // What has been chosen while the first style was loading.
    created.once('style.load', () =>
      created.getSource<GeoJSONSource>('places')?.setData(shown.current),
    );
    created.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    let tap: ReturnType<typeof setTimeout> | undefined;
    created.on('click', ({ lngLat }) => {
      if (tap) {
        clearTimeout(tap);
        tap = undefined;
        return;
      }
      tap = setTimeout(() => {
        tap = undefined;
        chosen.current(toLatLon(lngLat.wrap()));
      }, DOUBLE_TAP_MS);
    });
    // Not after a mere change of size, which would store a place nobody looked at.
    created.on('moveend', ({ originalEvent }) => {
      if (originalEvent) rememberPlace(viewOn(created));
    });
    created.on('movestart', ({ originalEvent }) => {
      if (originalEvent) byHand();
    });

    const canvas = created.getCanvas();
    canvas.addEventListener('focus', () => setKeyboard(canvas.matches(':focus-visible')));
    canvas.addEventListener('blur', () => setKeyboard(false));
    canvas.addEventListener('keydown', ({ key, repeat }) => {
      if (key === 'Enter' && !repeat) chosen.current(toLatLon(created.getCenter().wrap()));
    });
    map.current = created;
    return () => {
      clearTimeout(tap);
      created.remove();
    };
  }, [reports]);

  useEffect(() => {
    if (map.current)
      setStyle(map.current, style, {
        sources: { places: { type: 'geojson', data: shown.current } },
        layers: placeLayers('places'),
      });
  }, [style]);

  useEffect(() => {
    shown.current = placeShapes(place, position, parcels);
    map.current?.getSource<GeoJSONSource>('places')?.setData(shown.current);
  }, [place, position, parcels]);

  const { byHand } = useView(stage, place, position, parcels);

  return (
    <>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      <NoSignal state={state} empty={!place && !position && parcels.length === 0} />
      {keyboard && (
        <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <div style={{ ...line, width: 28, height: 2 }} />
          <div style={{ ...line, width: 2, height: 28 }} />
        </div>
      )}
      <MapNotice state={state} />
    </>
  );
}

const line = {
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  background: colours.nearBlack,
  boxShadow: '0 0 0 1px white',
} as const;

const toLatLon = ({ lat, lng }: { lat: number; lng: number }): LatLon => ({ lat, lon: lng });

const viewOn = (map: Map): View => ({
  ...toLatLon(map.getCenter().wrap()),
  zoom: map.getZoom(),
});
