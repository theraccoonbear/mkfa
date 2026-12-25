import { getVersion, Map, setWorkerUrl, type MapOptions } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { useMapStyle } from './useMapStyle';

export const uncached: RequestInit = { cache: 'no-cache' };

// Metro cannot bundle MapLibre's worker, so `npm run web:worker` puts it beside
// the page. The version keeps a cached worker from meeting a newer library.
setWorkerUrl(`${process.env['EXPO_BASE_URL'] ?? ''}/maplibre-gl-worker.mjs?v=${getVersion()}`);

/** A map in the browser, still without a style. `draw` adds the app's own layers to each style. */
export function createMap(
  options: MapOptions,
  reports: ReturnType<typeof useMapStyle>['reports'],
  draw: (map: Map) => void,
): Map {
  const map = new Map({ ...options, attributionControl: false });
  map.on('style.load', () => {
    draw(map);
    reports.styleLoaded();
  });
  map.on('error', (event) => {
    if ('sourceId' in event) reports.dataFailed();
    else reports.styleFailed();
  });
  map.on('idle', reports.finished);
  return map;
}
