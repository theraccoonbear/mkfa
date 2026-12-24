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
  useEffect(() => drawLines(container.current, [route]), [route]);
  return <div ref={container} style={{ position: 'absolute', inset: 0 }} />;
}

/** TrackMap for the browser, which only ever shows whole recordings. */
export function TrackMap({
  stretches,
}: {
  stretches: readonly (readonly LatLon[])[];
  live: boolean;
  id: number | undefined;
}) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => drawLines(container.current, stretches), [stretches]);
  return <div ref={container} style={{ position: 'absolute', inset: 0 }} />;
}

function drawLines(container: HTMLDivElement | null, lines: readonly (readonly LatLon[])[]) {
  if (!container) return;
  const map = new Map({
    container,
    style: MAP_STYLE_URL,
    bounds: bounds(lines.flat()),
    fitBoundsOptions: { padding: routePadding },
    attributionControl: false,
  });
  map.on('load', () => {
    map.addSource('route', {
      type: 'geojson',
      data: {
        type: 'MultiLineString',
        coordinates: lines.map((line) => toLineString(line).coordinates),
      },
    });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', ...routeLine });
  });
  return () => map.remove();
}
