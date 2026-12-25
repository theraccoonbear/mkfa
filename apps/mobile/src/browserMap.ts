import {
  getVersion,
  Map,
  setWorkerUrl,
  type MapOptions,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Outline } from '@mkfa/core/land';
import type { useMapStyle } from './useMapStyle';

export const uncached: RequestInit = { cache: 'no-cache' };

// Metro cannot bundle MapLibre's worker, so `npm run web:worker` puts it beside
// the page. The version keeps a cached worker from meeting a newer library.
setWorkerUrl(`${process.env['EXPO_BASE_URL'] ?? ''}/maplibre-gl-worker.mjs?v=${getVersion()}`);

/** What the app itself draws on the map. */
export type Overlay = Pick<StyleSpecification, 'sources' | 'layers'>;

/**
 * The layers for the parcels in a source, which have the kind "parcel". Almost black on white: the
 * difference in brightness sets the line apart from the route and from roads for every eye.
 */
export function parcelLayers(source: string): Overlay['layers'] {
  const filter: ['==', ['get', string], string] = ['==', ['get', 'kind'], 'parcel'];
  const layout = { 'line-join': 'round' } as const;
  return [
    {
      id: 'parcel-fill',
      type: 'fill',
      source,
      filter,
      paint: { 'fill-color': '#212529', 'fill-opacity': 0.08 },
    },
    {
      id: 'parcel-edge',
      type: 'line',
      source,
      filter,
      layout,
      paint: { 'line-color': 'white', 'line-width': 7 },
    },
    {
      id: 'parcel-line',
      type: 'line',
      source,
      filter,
      layout,
      paint: { 'line-color': '#212529', 'line-width': 3 },
    },
  ];
}

export const parcelFeatures = (parcels: readonly Outline[]): GeoJSON.Feature[] =>
  parcels.map((parcel) => ({
    type: 'Feature',
    properties: { kind: 'parcel' },
    geometry: {
      type: 'MultiPolygon',
      coordinates: parcel.map((part) => part.map((ring) => ring.map((corner) => [...corner]))),
    },
  }));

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
