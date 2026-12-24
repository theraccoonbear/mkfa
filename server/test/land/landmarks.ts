/** Public landmarks on land of a government body, so that no private person's name is recorded. */
export const LANDMARKS = {
  arches: { lat: 38.7, lon: -109.55 },
  maroonBells: { lat: 39.0708, lon: -106.989 },
  /** Iowa, inside the box around Wisconsin. */
  effigyMounds: { lat: 43.08153, lon: -91.19751 },
  /** Dane County */
  capitol: { lat: 43.0747, lon: -89.3842 },
  /** Columbia County */
  mudLake: { lat: 43.4102, lon: -89.2919 },
  /** Sauk County */
  devilsLake: { lat: 43.418, lon: -89.745 },
} as const;

export const PLACES: Record<string, readonly (keyof typeof LANDMARKS)[]> = {
  'pad-us': ['arches', 'maroonBells', 'capitol', 'devilsLake'],
  'wi-parcels': ['capitol', 'mudLake', 'devilsLake', 'effigyMounds'],
};
