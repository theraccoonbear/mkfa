import type { LatLon } from '@mkfa/core';
import type { StyleSpecification } from 'maplibre-gl';
// With its extension: the browser test runs this file in Node.
import { colours } from './colours.ts';
import type { SymbolImage } from './mapSymbols.ts';

/** OpenFreeMap's public instance; its terms are recorded in ADR-1004. */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

export const plainColour = colours.topoPaper;

/** Shown while the remote style does not load: a background for the route, and no map data. */
export const plainStyle: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': plainColour } }],
};

export const routeLine = {
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': colours.brightRaspberry, 'line-width': 5 },
} as const;

/**
 * The route that is followed, under the one that is recorded: a double line where that is a single
 * one, and wider, so that they can be told apart without colours and where one lies on the other.
 * Not a dashed line: the Android emulator did not draw one (ADR-1119).
 */
export const followedLines = [
  {
    id: 'followed-edge',
    type: 'line' as const,
    source: 'followed',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': colours.white, 'line-width': 12 },
  },
  {
    id: 'followed-line',
    type: 'line' as const,
    source: 'followed',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': colours.publicLandBlue, 'line-width': 9 },
  },
  {
    id: 'followed-middle',
    type: 'line' as const,
    source: 'followed',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': colours.white, 'line-width': 3 },
  },
] as const;

/**
 * What was not made on foot, beside the route (ADR-1168): hollow, so that it is known from that
 * without colours. Not a dashed line, for the same reason as above.
 */
export const rideLines = [
  {
    id: 'ride-edge',
    type: 'line',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': colours.nearBlack, 'line-width': 7 },
  },
  {
    id: 'ride-middle',
    type: 'line',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': colours.white, 'line-width': 3 },
  },
] as const;

/**
 * The kit's symbol for the current position. Two circles, because one has a single ring. Not an
 * image: MapLibre fades images in where they are new, so one that moves would flicker (ADR-1139).
 */
export const positionCircles = [
  {
    id: 'position-ring',
    type: 'circle' as const,
    paint: {
      'circle-radius': 8,
      'circle-color': colours.white,
      'circle-stroke-color': colours.nearBlack,
      'circle-stroke-width': 1.5,
    },
  },
  {
    id: 'position',
    type: 'circle' as const,
    paint: { 'circle-radius': 5.4, 'circle-color': colours.publicLandBlue },
  },
] as const;

/** From the middle of the position to the arc of the cone, in points of the screen. */
export const CONE_LENGTH = 56;

/**
 * Which way the phone faces, as a cone under the position. A shape, not an image, for the same
 * reason as the position. Its edge has to be seen on every ground, not its fill (ADR-1165).
 */
export const coneLayers = [
  {
    id: 'facing-fill',
    type: 'fill' as const,
    paint: { 'fill-color': colours.publicLandBlue, 'fill-opacity': 0.3 },
  },
  {
    id: 'facing-edge',
    type: 'line' as const,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': colours.nearBlack, 'line-width': 4 },
  },
  {
    id: 'facing-line',
    type: 'line' as const,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': colours.white, 'line-width': 2 },
  },
] as const;

/**
 * A ring at both ends of a part without a position (ADR-1160). The kit has no symbol for it; the
 * colours are those of its symbols, and nothing is inside, unlike the current position.
 */
export const gapRing = {
  paint: {
    'circle-radius': 4,
    'circle-color': colours.white,
    'circle-stroke-color': colours.nearBlack,
    'circle-stroke-width': 2,
  },
} as const;

/** Always drawn, and in the way of no label of the map, as a circle would be. */
const symbol = (image: SymbolImage, size: number) =>
  ({
    'icon-image': image,
    'icon-size': size,
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  }) as const;

/**
 * The kit's symbols for the ends of a route, and for received positions that the judged route does
 * not use, or has elsewhere. Those are smaller, since there can be one a second.
 */
export const symbolLayouts = {
  start: symbol('route-start', 1),
  end: symbol('route-end', 1),
  leftOut: symbol('fix-left-out', 0.6),
  moved: symbol('fix-corrected', 0.6),
} as const;

/** Received positions to be marked on the map. */
export interface Corrected {
  readonly leftOut: readonly LatLon[];
  readonly moved: readonly LatLon[];
}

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
