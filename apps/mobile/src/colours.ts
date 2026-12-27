/**
 * The colours of the app: the brand kit's, by their names in
 * assets/brand/COLORS_AND_SPEC.md, and two the kit has none for (#138).
 */
export const colours = {
  /** Primary brand: buttons, chosen states, the accuracy ring, the profile line. */
  raspberry: '#a61e4d',
  /** The route line, corrected GPS points. */
  brightRaspberry: '#d6336c',
  /** The letters behind the arrow of the app icon. */
  plum: '#4a1c2d',
  /** Text, parcel boundaries, one-colour ink. */
  nearBlack: '#212529',
  /** Public land, the current position, the followed route. */
  publicLandBlue: '#1864ab',
  /** Secondary text, left-out GPS points. */
  gray: '#495057',
  /** Panels, halos. */
  white: '#ffffff',
  /** Notices. */
  paleYellow: '#fff3bf',
  /** Light grounds: the map without tiles, grouped areas, pressed rows. */
  topoPaper: '#f1efea',
  /** Separators and grid lines. */
  lightContour: '#d2ccc0',
  /** Contour lines on dark grounds. */
  darkContour: '#32383e',
  /** Accent on dark grounds; the app has no dark theme yet. */
  surveyorBrass: '#e5a93c',
  /**
   * Links. Not in the kit: a darker public-land blue that keeps 4.5:1 on the
   * attribution's translucent white over dark tiles too, where the kit's blue does not.
   */
  link: '#0b4a8f',
  /** The track of a switch that is off. Not in the kit. */
  switchOff: '#adb5bd',
} as const;

/** A colour of the form #rrggbb with the given opacity, for React Native styles. */
export function withOpacity(colour: string, opacity: number): string {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}
