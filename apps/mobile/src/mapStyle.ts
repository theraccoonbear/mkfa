/** OpenFreeMap's public instance; its terms are recorded in ADR-1004. */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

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
