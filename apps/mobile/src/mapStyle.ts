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

export interface Padding {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Space around the route, in pixels, for the distance and the credit. */
export const routePadding: Padding = { top: 96, right: 48, bottom: 96, left: 48 };

/** For the example route, which has the button to the recordings and the notice below it. */
export const examplePadding: Padding = { ...routePadding, bottom: 128 };
/** The notice above that button. */
export const EXAMPLE_NOTICE_BOTTOM = 92;
