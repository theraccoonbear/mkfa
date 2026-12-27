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
  /** Sauk County, a parcel in two parts */
  devilsLakeBluff: { lat: 43.413, lon: -89.72 },
  /** Kenosha County, which withholds most owner names: the courthouse */
  kenoshaCourthouse: { lat: 42.5853, lon: -87.8207 },
  /** Hennepin County, where the areas of all three Minnesota layers overlap */
  minnehaha: { lat: 44.9153, lon: -93.211 },
  /** A public lake in Hennepin County that is no parcel */
  lakeHarriet: { lat: 44.922, lon: -93.3055 },
  /** Dakota County */
  lebanonHills: { lat: 44.779, lon: -93.129 },
  minnesotaZoo: { lat: 44.768, lon: -93.1965 },
  /** Ramsey County */
  minnesotaCapitol: { lat: 44.9551, lon: -93.1022 },
  comoPark: { lat: 44.982, lon: -93.153 },
  /** Ramsey County, a park in several parts, one with a hole */
  harrietIsland: { lat: 44.9366, lon: -93.0964 },
  /** Anoka County, Bunker Hills Regional Park, inside the area of Hennepin's layer too */
  bunkerHills: { lat: 45.22, lon: -93.285 },
  /** Carver County, Lake Minnewashta Regional Park, inside the area of Hennepin's layer too */
  lakeMinnewashta: { lat: 44.881, lon: -93.595 },
  /** Scott County, Murphy-Hanrehan Park Reserve */
  murphyHanrehan: { lat: 44.715, lon: -93.345 },
  /** Washington County, Lake Elmo Park Reserve */
  lakeElmoPark: { lat: 44.985, lon: -92.895 },
  /** Lakefront Park in Hudson, Wisconsin, inside the area of Washington County's layer */
  hudsonLakefront: { lat: 44.9765, lon: -92.759 },
  /** Olmsted County, Rochester */
  olmstedGovernmentCenter: { lat: 44.0198, lon: -92.46 },
  rochesterLibrary: { lat: 44.0218, lon: -92.4614 },
  /** Stearns County, whose owner fields are empty, inside the area of Sherburne's parcels */
  stCloudState: { lat: 45.5508, lon: -94.151 },
  /** Hennepin County, inside the area of Wright's parcels */
  lakeRebecca: { lat: 45.068, lon: -93.758 },
  /** Clearwater County, whose owner fields are empty, outside the area of every enabled county */
  itascaHeadwaters: { lat: 47.2394, lon: -95.2075 },
} as const;

export const PLACES: Record<string, readonly (keyof typeof LANDMARKS)[]> = {
  'pad-us': [
    'arches',
    'maroonBells',
    'capitol',
    'devilsLake',
    'kenoshaCourthouse',
    'minnehaha',
    'lakeHarriet',
    'minnesotaCapitol',
  ],
  'wi-parcels': [
    'capitol',
    'mudLake',
    'devilsLake',
    'devilsLakeBluff',
    'kenoshaCourthouse',
    'effigyMounds',
  ],
  'mn-metro-parcels': [
    'minnehaha',
    'lakeHarriet',
    'lebanonHills',
    'minnesotaZoo',
    'minnesotaCapitol',
    'comoPark',
    'harrietIsland',
    'bunkerHills',
    'lakeMinnewashta',
    'murphyHanrehan',
    'lakeElmoPark',
    'hudsonLakefront',
  ],
  'mn-statewide-parcels': [
    'olmstedGovernmentCenter',
    'rochesterLibrary',
    'stCloudState',
    'lakeRebecca',
  ],
};
