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

/** A newer version of the app may have stored a kind that this one does not know. */
export const nameOfKind = (kind: string): string | undefined =>
  (KIND_NAMES as Partial<Record<string, string>>)[kind];
