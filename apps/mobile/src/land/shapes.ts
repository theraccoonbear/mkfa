import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { circle } from '../geo';
import type { Position } from './position';
import { colours } from '../colours';
import { positionCircles } from '../mapStyle';

// Without types of MapLibre's: the browser and the apps have different versions of them.
const only = (kind: string): ['==', ['get', string], string] => ['==', ['get', 'kind'], kind];

/**
 * The layers for the parcels in a source, which have the kind "parcel". Almost black on white: the
 * difference in brightness sets the line apart from the route and from roads for every eye.
 */
export function parcelLayers(source: string) {
  const filter = only('parcel');
  const layout = { 'line-join': 'round' } as const;
  return [
    {
      id: 'parcel-fill',
      type: 'fill' as const,
      source,
      filter,
      paint: { 'fill-color': colours.nearBlack, 'fill-opacity': 0.08 },
    },
    {
      id: 'parcel-edge',
      type: 'line' as const,
      source,
      filter,
      layout,
      paint: { 'line-color': colours.white, 'line-width': 7 },
    },
    {
      id: 'parcel-line',
      type: 'line' as const,
      source,
      filter,
      layout,
      paint: { 'line-color': colours.nearBlack, 'line-width': 3 },
    },
  ];
}

/** The parcels, the position with its circle, and the place that was asked about. */
export const placeLayers = (source: string) => [
  ...parcelLayers(source),
  {
    id: 'accuracy',
    type: 'fill' as const,
    source,
    filter: only('accuracy'),
    paint: {
      'fill-color': colours.publicLandBlue,
      'fill-opacity': 0.2,
      'fill-outline-color': colours.publicLandBlue,
    },
  },
  {
    id: 'place',
    type: 'circle' as const,
    source,
    filter: only('place'),
    paint: {
      'circle-radius': 12,
      'circle-opacity': 0,
      'circle-stroke-color': colours.raspberry,
      'circle-stroke-width': 4,
    },
  },
  ...positionCircles.map((layer) => ({ ...layer, source, filter: only('position') })),
];

/** Three sizes for groups of saved places, and one for a place alone. */
const size = (groups: readonly [number, number, number], alone: number) =>
  [
    'case',
    ['has', 'point_count'],
    ['step', ['get', 'point_count'], groups[0], 10, groups[1], 50, groups[2]],
    alone,
  ] as unknown as number;

/**
 * Saved places, and groups of them: a disc with a white middle, where the position has a white edge
 * around a dark middle, so that no one has to tell them apart by colour. A group is larger and has
 * a dot in its middle. No number: letters need the glyphs of the style, which can be missing without
 * a connection, and then nothing of the source would be drawn (ADR-1212).
 */
export const savedLayers = [
  {
    id: 'saved-edge',
    type: 'circle' as const,
    paint: {
      'circle-radius': size([14, 18, 22], 9.5),
      'circle-color': colours.white,
      'circle-stroke-color': colours.nearBlack,
      'circle-stroke-width': 1.5,
    },
  },
  {
    id: 'saved-disc',
    type: 'circle' as const,
    paint: { 'circle-radius': size([12, 16, 20], 7.5), 'circle-color': colours.raspberry },
  },
  {
    id: 'saved-middle',
    type: 'circle' as const,
    paint: { 'circle-radius': size([7.5, 10, 13], 3), 'circle-color': colours.white },
  },
  {
    id: 'saved-group',
    type: 'circle' as const,
    filter: ['has', 'point_count'] as ['has', string],
    paint: { 'circle-radius': size([3.5, 5, 7], 0), 'circle-color': colours.raspberry },
  },
];

const feature = (kind: string, geometry: GeoJSON.Geometry): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { kind },
  geometry,
});

const point = ({ lat, lon }: LatLon): GeoJSON.Point => ({ type: 'Point', coordinates: [lon, lat] });

const areas = (parcels: readonly Outline[]) =>
  parcels.map((parcel) =>
    feature('parcel', {
      type: 'MultiPolygon',
      coordinates: parcel.map((part) => part.map((ring) => ring.map((corner) => [...corner]))),
    }),
  );

export const parcelShapes = (parcels: readonly Outline[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: areas(parcels),
});

export const placeShapes = (
  place: LatLon | undefined,
  position: Position | undefined,
  parcels: readonly Outline[],
): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    ...areas(parcels),
    ...(position
      ? [
          feature('accuracy', circle(position, position.accuracy)),
          feature('position', point(position)),
        ]
      : []),
    ...(place ? [feature('place', point(place))] : []),
  ],
});

/** The saved places with their ids, and nothing else about them. */
export const savedShapes = (
  places: readonly { readonly id: number; readonly at: LatLon }[],
): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: places.map(({ id, at }) => ({
    type: 'Feature',
    properties: { place: id },
    geometry: point(at),
  })),
});
