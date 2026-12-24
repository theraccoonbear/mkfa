import type { StyleSpecification } from 'maplibre-gl';

/** OpenFreeMap's public instance; its terms are recorded in ADR-1004. */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

export const plainColour = '#e9e6df';

/** Shown while the remote style does not load: a background for the route, and no map data. */
export const plainStyle: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': plainColour } }],
};

export const routeLine = {
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': '#d6336c', 'line-width': 5 },
} as const;

/** Space around the route, in pixels, for the distance and the credit. */
export const routePadding = { top: 96, right: 48, bottom: 96, left: 48 };
