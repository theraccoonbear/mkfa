import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { circle } from '../geo';
import type { Position } from './position';
import { colours } from '../colours';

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
  {
    id: 'position',
    type: 'circle' as const,
    source,
    filter: only('position'),
    paint: {
      'circle-radius': 7,
      'circle-color': colours.publicLandBlue,
      'circle-stroke-color': colours.white,
      'circle-stroke-width': 2,
    },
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
