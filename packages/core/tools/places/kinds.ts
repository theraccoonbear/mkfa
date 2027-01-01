// How the categories of the sources map to the kinds of mkfa (ADR-1208). A place can have several.
import { PLACE_KINDS, type PlaceKind } from '../../src/saved-places/kinds.ts';

type Categories = Partial<Record<PlaceKind, ReadonlySet<string>>>;
/** As extract.sql writes it. */
export interface OvertureCategory {
  readonly name: string;
  readonly tp?: string | null;
  readonly bc?: string | null;
  readonly l0?: string | null;
}
export type Tags = Readonly<Record<string, string | null>>;

const set = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/** Overture: taxonomy.primary where it is listed here, basic_category otherwise. */
const OVERTURE: Categories = {
  restaurant: set(`restaurant fast_food_restaurant casual_eatery food_truck_stand food_court
    sandwich_shop diner delicatessen gastropub bistro tapas_bar`),
  cafe: set(`coffee_shop cafe smoothie_juice_bar non_alcoholic_beverage_venue bakery ice_cream_shop
    dessert_shop bagel_shop donut_shop frozen_yogurt_shop cupcake_shop gelato_shop pie_shop
    candy_store chocolatier`),
  bar: set(`bar brewery lounge winery distillery alcoholic_beverage_venue gastropub`),
  museum: set(`museum art_gallery planetarium science_attraction`),
  sight: set(`historic_site monument lighthouse memorial_site zoo aquarium animal_attraction
    amusement_attraction sculpture_statue street_art bridge garden botanical_garden waterfall`),
  entertainment: set(`music_venue theatre_venue movie_theater performing_arts_venue comedy_club
    amusement_park arcade casino stadium_arena dance_club nightlife_venue festival_venue
    fairgrounds water_park gaming_venue event_venue`),
  hike: set(`hiking_trail mountain_bike_trail recreational_trail_or_path nature_reserve state_park
    national_park forest wildlife_sanctuary mountain`),
  park: set(`park state_park national_park dog_park playground`),
  water: set(`lake river beach waterfall marina`),
  camping: set(`campground rv_park`),
  lodging: set(
    `hotel lodging resort private_lodging bed_and_breakfast inn lodge cabin cottage hostel`,
  ),
  sport: set(`golf_course skating_rink swimming_pool skate_park sport_or_fitness_facility
    sport_field sport_court sports_complex`),
};
/** Basic categories that hold more than one of our kinds: the finer category decides. */
const MIXED = set('casual_eatery park');

/** OpenStreetMap: key=value of the tags that say what a place is. */
const OSM: Categories = {
  restaurant: set(`amenity=restaurant amenity=fast_food amenity=food_court`),
  cafe: set(`amenity=cafe amenity=ice_cream shop=coffee shop=bakery shop=pastry shop=confectionery
    shop=chocolate shop=ice_cream`),
  bar: set(`amenity=bar amenity=pub amenity=biergarten craft=brewery craft=winery craft=distillery
    shop=wine`),
  museum: set(`tourism=museum tourism=gallery amenity=arts_centre amenity=planetarium`),
  sight: set(`tourism=attraction tourism=viewpoint tourism=zoo tourism=aquarium historic=monument
    historic=memorial historic=heritage historic=ruins historic=lighthouse historic=ship
    historic=building historic=house historic=archaeological_site leisure=garden`),
  entertainment: set(`amenity=theatre amenity=cinema amenity=casino amenity=nightclub
    amenity=events_venue tourism=theme_park leisure=water_park leisure=stadium
    leisure=bowling_alley leisure=amusement_arcade`),
  hike: set(`highway=trailhead highway=path highway=footway highway=track highway=bridleway
    highway=cycleway route=hiking route=foot route=walking leisure=nature_reserve
    boundary=protected_area boundary=national_park boundary=state_park boundary=forest landuse=forest
    landuse=conservation information=trailhead`),
  park: set(`leisure=park leisure=playground leisure=dog_park boundary=state_park
    boundary=national_park landuse=recreation_ground tourism=picnic_site`),
  water: set(`leisure=swimming_area leisure=marina leisure=slipway natural=water`),
  camping: set(`tourism=camp_site tourism=caravan_site`),
  lodging: set(`tourism=hotel tourism=motel tourism=guest_house tourism=hostel tourism=chalet
    tourism=apartment leisure=resort`),
  sport: set(`leisure=golf_course leisure=sports_centre leisure=ice_rink leisure=swimming_pool
    leisure=miniature_golf leisure=disc_golf_course landuse=winter_sports`),
};

/**
 * Words in a name that say more about walking than the category does: a state park is "park" in both
 * sources, like the playground round the corner.
 */
const HIKE_NAME =
  /\b(trail ?heads?|trails?|state (park|forest|recreation area)|natural areas?|sna|nature (preserve|reserve|center|area|sanctuary)|preserve|national (park|forest|lakeshore|monument|wildlife refuge|scenic riverway)|wilderness|wildlife (area|management area|refuge)|conservancy|conservation area|county forest|regional park|park reserve)\b/i;
/** These say it whatever the category is: Overture has natural areas as "political_organization". */
const SURELY_HIKE_NAME =
  /\b(trail ?head|state (park|forest|trail|recreation area)|natural area|sna|nature preserve|wildlife (management area|refuge))\b/i;
const NOT_HIKE_NAME =
  /\b(golf|trailers?|court|apartments?|inn|motel|bar|grill|rv|club|friends|association|foundation|llc|inc|school|church|storage)\b/i;
export const hikeByName = (name: string): boolean =>
  HIKE_NAME.test(name) && !NOT_HIKE_NAME.test(name);

const OUTDOORS: ReadonlySet<PlaceKind> = new Set<PlaceKind>(['hike', 'park', 'water', 'camping']);
export const isOutdoors = (kinds: readonly PlaceKind[]): boolean =>
  kinds.some((kind) => OUTDOORS.has(kind));

/** Without the kinds that come from Overture: each has one source, for the sake of the ODbL (ADR-1208). */
export const outdoorsOnly = (kinds: readonly PlaceKind[]): PlaceKind[] =>
  kinds.filter((kind) => OUTDOORS.has(kind));

const surelyHike = (name: string): boolean =>
  SURELY_HIKE_NAME.test(name) && !NOT_HIKE_NAME.test(name);

function withName(kinds: PlaceKind[], name: string): PlaceKind[] {
  const more = (kinds.includes('park') && hikeByName(name)) || surelyHike(name);
  return more && !kinds.includes('hike') ? [...kinds, 'hike'] : kinds;
}

export function kindsOfOverture({ name, tp, bc, l0 }: OvertureCategory): PlaceKind[] {
  const has = (value?: string | null) =>
    PLACE_KINDS.filter((kind) => value && OVERTURE[kind]?.has(value));
  let kinds = has(tp);
  if (!kinds.length && !(bc && MIXED.has(bc) && tp !== bc)) kinds = has(bc);
  if (!kinds.length && bc === 'casual_eatery') kinds = ['restaurant'];
  if (!kinds.length && l0 === 'shopping') kinds = ['shop'];
  return withName(kinds, name);
}

export function kindsOfOsm(tags: Tags, name: string): PlaceKind[] {
  const kinds = PLACE_KINDS.filter((kind) =>
    Object.entries(tags).some(([key, value]) => value && OSM[kind]?.has(key + '=' + value)),
  );
  if (!kinds.length && tags['shop']) kinds.push('shop');
  // a pavement or a farm track with a name is no place to hike unless the name says so
  if (['footway', 'track', 'cycleway'].includes(tags['highway'] ?? '') && !hikeByName(name))
    return [];
  return withName(kinds, name);
}

/**
 * The categories listed above that no place has any more. Overture renames some every few months
 * (https://docs.overturemaps.org/guides/places/); their places would be gone without a word. In the
 * two states all were in use in the release 2026-12-16.0.
 */
export function missingCategories(places: readonly OvertureCategory[]): string[] {
  const seen = new Set(places.flatMap(({ tp, bc }) => [tp, bc]));
  return [...new Set(Object.values(OVERTURE).flatMap((values) => [...values]))].filter(
    (category) => !seen.has(category),
  );
}
