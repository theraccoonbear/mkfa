import type { PlaceKind } from '@mkfa/core/saved-places';

export const KIND_NAMES: Record<PlaceKind, string> = {
  restaurant: 'Restaurant',
  cafe: 'Café',
  bar: 'Bar',
  shop: 'Shop',
  museum: 'Museum',
  sight: 'Sight',
  entertainment: 'Entertainment',
  hike: 'Place to hike',
  park: 'Park',
  water: 'Water',
  camping: 'Camping',
  lodging: 'Lodging',
  sport: 'Sport',
};

/** As what is chosen from. */
export const KINDS_IN_PLURAL: Record<PlaceKind, string> = {
  ...KIND_NAMES,
  restaurant: 'Restaurants',
  cafe: 'Cafés',
  bar: 'Bars',
  shop: 'Shops',
  museum: 'Museums',
  sight: 'Sights',
  hike: 'Places to hike',
  park: 'Parks',
  sport: 'Sports',
};

/** A newer version of the app may have stored a kind that this one does not know. */
export const nameOfKind = (kind: string): string | undefined =>
  (KIND_NAMES as Partial<Record<string, string>>)[kind];
