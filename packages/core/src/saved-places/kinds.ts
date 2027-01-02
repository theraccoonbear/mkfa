/** What a place can be filtered by (ADR-1208). A place can have several kinds, or none of them. */
export const PLACE_KINDS = [
  'restaurant',
  'cafe',
  'bar',
  'shop',
  'museum',
  'sight',
  'entertainment',
  'hike',
  'park',
  'water',
  'camping',
  'lodging',
  'sport',
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/**
 * Words that say the kind. "hike" is so by definition: these are the places that the kind is for.
 * The others are right for 89 to 98% of the names that have them in Overture Maps and OpenStreetMap
 * (ADR-1209). "Grill", "cafe", "tavern", "inn" and "hotel" do not reach that in both.
 */
const SAYING_WORDS: Partial<Record<PlaceKind, RegExp>> = {
  hike: /\b(?:trail ?heads?|state (?:park|forest|trail|recreation area)|natural area|sna|nature preserve|wildlife (?:area|management area|refuge)|national (?:park|forest|lakeshore|wildlife refuge))\b|\btrails?$/i,
  park: /\b(?:dog park|playground)\b|\bpark$/i,
  camping: /\bcampground\b/i,
  lodging: /\b(?:motel|suites|bed (?:and|&) breakfast)\b/i,
  museum: /\b(?:museum|historical society)\b/i,
  cafe: /\bcoffee\b/i,
  restaurant: /\b(?:restaurant|diner|pizza|pizzeria|bbq|sushi|taqueria|steakhouse)\b/i,
  bar: /\bdistillery\b/i,
};
/** With one of these the place only has its name from such a place: "Friends of … State Park". */
const NAMED_AFTER =
  /\b(?:friends|association|foundation|llc|inc|school|church|storage|apartments?|realty|trailers?|golf|club|rv)\b/i;
/** A business that is called after the outdoors: "Trailhead Bar & Grill". */
const BUSINESS =
  /\b(?:bar|grille?|cafe|café|coffee|restaurant|diner|pizza|pizzeria|bbq|pub|tavern|saloon|brewery|brewing|distillery|inn|motel|hotel|lodge|resort|suites|store|shop|market)\b/i;

/** The kinds that the words of a name say, without any data. Mostly none. */
export function kindsByName(name: string): readonly PlaceKind[] {
  if (NAMED_AFTER.test(name)) return [];
  const text = name.trim();
  const isBusiness = BUSINESS.test(text);
  return PLACE_KINDS.filter(
    (kind) =>
      SAYING_WORDS[kind]?.test(text) && !(isBusiness && (kind === 'hike' || kind === 'park')),
  );
}
