const REPOSITORY = 'https://github.com/theraccoonbear/mkfa';
/** A file of the repository, as it is on the default branch. */
const fileOf = (path: string) => `${REPOSITORY}/blob/main/${path}`;

export interface Link {
  readonly label: string;
  readonly url: string;
}

/** Fixed addresses: nothing about the user, the phone or the build is in them. */
export const APP_LINKS: readonly Link[] = [
  // Help pages come first here, once there are some (#155).
  { label: 'Report a problem', url: `${REPOSITORY}/issues` },
  { label: 'Source code', url: REPOSITORY },
  { label: 'MIT licence', url: fileOf('LICENSE') },
];

/** The credits that the files of places ask for (ADR-1208). */
export const PLACE_CREDITS: readonly Link[] = [
  { label: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
  {
    label: 'Overture Maps Foundation and its sources',
    url: 'https://docs.overturemaps.org/attribution/',
  },
  {
    label: 'Notice of Foursquare',
    url: fileOf('apps/mobile/assets/places/FOURSQUARE-NOTICE.txt'),
  },
];

export interface Licence {
  readonly label: string;
  /** In assets/places, which comes with the app. */
  readonly file: string;
}

export const PLACE_LICENCES: readonly Licence[] = [
  { label: 'Text of the Open Database License 1.0', file: 'ODbL-1.0.txt' },
  { label: 'Text of CDLA Permissive 2.0', file: 'CDLA-Permissive-2.0.txt' },
  { label: 'Text of the Apache License 2.0', file: 'Apache-2.0.txt' },
  { label: 'Text of the notice of Foursquare', file: 'FOURSQUARE-NOTICE.txt' },
  { label: 'Text of CC0 1.0', file: 'CC0-1.0.txt' },
];

/** Where the project has written down what each source allows and asks for. */
export const TERMS: readonly Link[] = [
  {
    label: 'Terms of the map',
    url: fileOf('docs/adr/1004-openfreemap-and-a-generated-android-project.md'),
  },
  {
    label: 'Terms of PAD-US and the Wisconsin parcels',
    url: fileOf('docs/adr/1008-land-sources.md'),
  },
  {
    label: 'Terms of the Minnesota parcels',
    url: fileOf('docs/adr/1019-minnesota-parcels.md'),
  },
  {
    label: 'Terms of the statewide Minnesota parcels',
    url: fileOf('docs/adr/1133-minnesota-statewide-parcels.md'),
  },
  {
    label: 'Terms of the heights',
    url: fileOf('docs/adr/1110-climb-from-the-ground.md'),
  },
  {
    label: 'Terms of the kinds of saved places',
    url: fileOf('apps/mobile/assets/places/README.md'),
  },
];
