import type { LatLon } from '@mkfa/core';
import { getVersion, Map, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';
import { bounds, toLineString } from './geo';
import { MapNotice } from './MapNotice';
import { routeLine, routePadding } from './mapStyle';
import { useMapStyle } from './useMapStyle';

const uncached: RequestInit = { cache: 'no-cache' };

// Metro cannot bundle MapLibre's worker, so `npm run web:worker` puts it beside
// the page. The version keeps a cached worker from meeting a newer library.
setWorkerUrl(`${process.env['EXPO_BASE_URL'] ?? ''}/maplibre-gl-worker.mjs?v=${getVersion()}`);

/** RouteMap for the browser. The credit is drawn by Attribution. */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const { style, state, reports } = useMapStyle(uncached);
  useEffect(() => {
    if (!container.current) return;
    const created = new Map({
      container: container.current,
      bounds: bounds(route),
      fitBoundsOptions: { padding: routePadding },
      attributionControl: false,
    });
    created.on('style.load', () => {
      created.addSource('route', { type: 'geojson', data: toLineString(route) });
      created.addLayer({ id: 'route-line', type: 'line', source: 'route', ...routeLine });
      reports.styleLoaded();
    });
    created.on('error', (event) => {
      if ('sourceId' in event) reports.dataFailed();
      else reports.styleFailed();
    });
    created.on('idle', reports.finished);
    map.current = created;
    return () => created.remove();
  }, [route, reports]);
  useEffect(() => {
    map.current?.setStyle(style, { diff: false });
  }, [route, style]);
  return (
    <>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      <MapNotice state={state} />
    </>
  );
}
