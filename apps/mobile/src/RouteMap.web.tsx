import type { LatLon } from '@mkfa/core';
import { getVersion, Map, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';
import { bounds, toLineString } from './geo';
import { MAP_STYLE_URL, routeLine, routePadding } from './mapStyle';

// Metro cannot bundle MapLibre's worker, so `npm run web:worker` puts it beside
// the page. The version keeps a cached worker from meeting a newer library.
setWorkerUrl(`${process.env['EXPO_BASE_URL'] ?? ''}/maplibre-gl-worker.mjs?v=${getVersion()}`);

/** RouteMap for the browser. The credit is drawn by Attribution. */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current) return;
    const map = new Map({
      container: container.current,
      style: MAP_STYLE_URL,
      bounds: bounds(route),
      fitBoundsOptions: { padding: routePadding },
      attributionControl: false,
    });
    map.on('load', () => {
      map.addSource('route', { type: 'geojson', data: toLineString(route) });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', ...routeLine });
    });
    return () => map.remove();
  }, [route]);
  return <div ref={container} style={{ position: 'absolute', inset: 0 }} />;
}
