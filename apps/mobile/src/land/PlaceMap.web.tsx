import type { LatLon } from '@mkfa/core';
import { NavigationControl, type GeoJSONSource, type Map } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { createMap, setStyle, uncached, type Overlay } from '../browserMap';
import { bounds, circle } from '../geo';
import { MapNotice } from '../MapNotice';
import { useMapStyle } from '../useMapStyle';
import type { Position } from './browserPosition';
import { lastPlace, rememberPlace } from './lastPlace';

/** Southern Wisconsin and the Twin Cities: west, south, east, north. */
const OVERVIEW: [number, number, number, number] = [-93.8, 42.4, -87.7, 45.3];
/** A second tap within this time is a double tap, which zooms. */
const DOUBLE_TAP_MS = 300;
const POSITION_ZOOM = 15;

const LABEL =
  'Map. The arrow keys move it, plus and minus zoom, and Enter asks about the place in the middle.';

/** A map to move about in. A tap, or Enter, chooses a place. A new `position` is centred. */
export function PlaceMap({
  place,
  position,
  choose,
}: {
  place: LatLon | undefined;
  position: Position | undefined;
  choose: (place: LatLon) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const shown = useRef<GeoJSON.FeatureCollection>(features(place, position));
  const chosen = useRef(choose);
  const [keyboard, setKeyboard] = useState(false);
  const { style, state, reports } = useMapStyle(uncached);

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
      if (originalEvent) remember(created);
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
    if (map.current) setStyle(map.current, style, drawing(shown.current));
  }, [style]);

  useEffect(() => {
    shown.current = features(place, position);
    map.current?.getSource<GeoJSONSource>('places')?.setData(shown.current);
  }, [place, position]);

  useEffect(() => {
    if (!position || !map.current) return;
    const [ring = []] = circle(position, position.accuracy).coordinates;
    const box = bounds(ring.map(([lon = 0, lat = 0]) => ({ lat, lon })));
    map.current.fitBounds(box, { padding: 24, maxZoom: POSITION_ZOOM, animate: false });
    remember(map.current);
  }, [position]);

  return (
    <>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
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
  background: 'black',
  boxShadow: '0 0 0 1px white',
} as const;

const toLatLon = ({ lat, lng }: { lat: number; lng: number }): LatLon => ({ lat, lon: lng });

const remember = (map: Map) =>
  rememberPlace({ ...toLatLon(map.getCenter().wrap()), zoom: map.getZoom() });

function features(place?: LatLon, position?: Position): GeoJSON.FeatureCollection {
  const feature = (kind: string, geometry: GeoJSON.Geometry): GeoJSON.Feature => ({
    type: 'Feature',
    properties: { kind },
    geometry,
  });
  const point = ({ lat, lon }: LatLon): GeoJSON.Point => ({
    type: 'Point',
    coordinates: [lon, lat],
  });
  return {
    type: 'FeatureCollection',
    features: [
      ...(position
        ? [
            feature('accuracy', circle(position, position.accuracy)),
            feature('position', point(position)),
          ]
        : []),
      ...(place ? [feature('place', point(place))] : []),
    ],
  };
}

const drawing = (data: GeoJSON.FeatureCollection): Overlay => ({
  sources: { places: { type: 'geojson', data } },
  layers: [
    {
      id: 'accuracy',
      type: 'fill',
      source: 'places',
      filter: ['==', ['get', 'kind'], 'accuracy'],
      paint: { 'fill-color': '#1864ab', 'fill-opacity': 0.2, 'fill-outline-color': '#1864ab' },
    },
    {
      id: 'place',
      type: 'circle',
      source: 'places',
      filter: ['==', ['get', 'kind'], 'place'],
      paint: {
        'circle-radius': 12,
        'circle-opacity': 0,
        'circle-stroke-color': '#a61e4d',
        'circle-stroke-width': 4,
      },
    },
    {
      id: 'position',
      type: 'circle',
      source: 'places',
      filter: ['==', ['get', 'kind'], 'position'],
      paint: {
        'circle-radius': 7,
        'circle-color': '#1864ab',
        'circle-stroke-color': 'white',
        'circle-stroke-width': 2,
      },
    },
  ],
});
