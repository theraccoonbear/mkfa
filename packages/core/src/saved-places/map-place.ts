import { isValidLatLon, type LatLon } from '../latlon.ts';
import type { PlaceKind } from './kinds.ts';

/** A named place as the map has it. */
export interface MapPlace {
  readonly name: string;
  /** None where the map says nothing that fits. */
  readonly kinds: readonly PlaceKind[];
  readonly position: LatLon;
}

/** What MapLibre gives for something that is drawn. */
export interface DrawnFeature {
  readonly properties?: Readonly<Record<string, unknown>> | null;
  readonly geometry?: { readonly type: string; readonly coordinates?: unknown } | null;
}

const MAX_NAME = 300;

/**
 * Values of OpenStreetMap, which the layer "poi" of the tiles has as `subclass`, and its more
 * general `class`: https://openmaptiles.org/schema/#poi. The finer one decides.
 */
const KINDS: Partial<Record<PlaceKind, string>> = {
  restaurant: 'restaurant fast_food food_court',
  cafe: 'cafe ice_cream coffee bakery pastry confectionery chocolate',
  bar: 'bar pub biergarten beer wine',
  shop: 'shop clothing_store grocery alcohol_shop',
  museum: 'museum gallery arts_centre art_gallery',
  sight: 'attraction viewpoint zoo aquarium monument memorial castle ruins garden',
  entertainment: 'theatre cinema nightclub theme_park water_park casino bowling_alley stadium',
  hike: 'nature_reserve',
  park: 'park playground dog_park picnic_site',
  water: 'marina swimming_area harbor',
  camping: 'camp_site caravan_site campsite',
  lodging: 'hotel motel guest_house hostel chalet bed_and_breakfast lodging',
  sport: 'golf golf_course miniature_golf sports_centre ice_rink swimming_pool swimming',
};
const KIND_OF = new Map(
  Object.entries(KINDS).flatMap(([kind, values]) =>
    values.split(' ').map((value) => [value, kind as PlaceKind] as const),
  ),
);

/**
 * The named place nearest to a point, of what is drawn around it. Roads, towns and lakes have names
 * too: only the places of the layer "poi" have a `subclass`, and their style is not ours to know.
 */
export function readMapPlace(
  features: readonly DrawnFeature[],
  { lat, lon }: LatLon,
): MapPlace | undefined {
  const narrowing = Math.cos((lat * Math.PI) / 180);
  let nearest: MapPlace | undefined;
  let least = Infinity;
  for (const { properties, geometry } of features) {
    const name = [properties?.['name'], properties?.['name:latin']].find(
      (text): text is string => typeof text === 'string' && text.trim() !== '',
    );
    if (name === undefined || typeof properties?.['subclass'] !== 'string') continue;
    for (const position of pointsOf(geometry)) {
      const away = Math.hypot(position.lat - lat, (position.lon - lon) * narrowing);
      if (away >= least) continue;
      least = away;
      const kind = [properties['subclass'], properties['class']]
        .map((value) => KIND_OF.get(String(value)))
        .find((found) => found !== undefined);
      nearest = { name: name.trim().slice(0, MAX_NAME), kinds: kind ? [kind] : [], position };
    }
  }
  return nearest;
}

function pointsOf(geometry: DrawnFeature['geometry']): LatLon[] {
  const points =
    geometry?.type === 'Point'
      ? [geometry.coordinates]
      : geometry?.type === 'MultiPoint' && Array.isArray(geometry.coordinates)
        ? (geometry.coordinates as unknown[])
        : [];
  return points.flatMap((point) => {
    if (!Array.isArray(point)) return [];
    const position = { lat: Number(point[1]), lon: Number(point[0]) };
    return isValidLatLon(position) ? [position] : [];
  });
}

/**
 * Opens Google Maps at a position, without a key:
 * https://developers.google.com/maps/documentation/urls/get-started#search-action. Not by the
 * name: that can lead to another place of the same name.
 */
export const mapsAddressOf = ({ lat, lon }: LatLon): string =>
  `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)}%2C${lon.toFixed(6)}`;
