import {
  getVersion,
  Map,
  setWorkerUrl,
  type MapOptions,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { useMapStyle } from './useMapStyle';

export const uncached: RequestInit = { cache: 'no-cache' };

// Metro cannot bundle MapLibre's worker, so `npm run web:worker` puts it beside
// the page. The version keeps a cached worker from meeting a newer library.
setWorkerUrl(`${process.env['EXPO_BASE_URL'] ?? ''}/maplibre-gl-worker.mjs?v=${getVersion()}`);

/** What the app itself draws on the map. */
export type Overlay = Pick<StyleSpecification, 'sources' | 'layers'>;

/** A map in the browser, still without a style. */
export function createMap(
  options: MapOptions,
  reports: ReturnType<typeof useMapStyle>['reports'],
): Map {
  const map = new Map({ ...options, attributionControl: false });
  map.on('style.load', reports.styleLoaded);
  map.on('error', (event) => {
    if ('sourceId' in event) reports.dataFailed();
    else reports.styleFailed();
  });
  map.on('idle', reports.finished);
  return map;
}

/**
 * Changes the style under the overlay. A style that is built anew loads the
 * overlay's sources again and shows the map without them until then, so only
 * the differences are applied wherever a style has loaded before.
 */
export function setStyle(map: Map, style: string | StyleSpecification, overlay: Overlay): void {
  const transformStyle = (_: unknown, next: StyleSpecification) => ({
    ...next,
    sources: { ...next.sources, ...overlay.sources },
    layers: [...next.layers, ...overlay.layers],
  });
  if (map.getStyle()) map.setStyle(style, { transformStyle });
  // With transformStyle MapLibre waits for the style before, which may never load.
  else if (typeof style === 'string') map.setStyle(style, { diff: false, transformStyle });
  else map.setStyle(transformStyle(undefined, style), { diff: false });
}
