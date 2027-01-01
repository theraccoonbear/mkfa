// Proposed kinds of #208 and how the categories of the sources map to them. A place can have several.

export const KINDS = [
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
];

const set = (text) => new Set(text.trim().split(/\s+/));

/** Overture: taxonomy.primary where it is listed here, basic_category otherwise. */
const OVERTURE = {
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
const OSM = {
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
export const hikeByName = (name) => HIKE_NAME.test(name) && !NOT_HIKE_NAME.test(name);

const OUTDOORS = new Set(['hike', 'park', 'water', 'camping']);
export const isOutdoors = (kinds) => kinds.some((kind) => OUTDOORS.has(kind));

const surelyHike = (name) => SURELY_HIKE_NAME.test(name) && !NOT_HIKE_NAME.test(name);

function withName(kinds, name) {
  const more = (kinds.includes('park') && hikeByName(name)) || surelyHike(name);
  return more && !kinds.includes('hike') ? [...kinds, 'hike'] : kinds;
}

export function kindsOfOverture({ name, tp, bc, l0 }) {
  const has = (value) => KINDS.filter((kind) => OVERTURE[kind]?.has(value));
  let kinds = has(tp);
  if (!kinds.length && !(MIXED.has(bc) && tp !== bc)) kinds = has(bc);
  if (!kinds.length && bc === 'casual_eatery') kinds = ['restaurant'];
  if (!kinds.length && l0 === 'shopping') kinds = ['shop'];
  return withName(kinds, name);
}

export function kindsOfOsm(tags, name) {
  const kinds = KINDS.filter((kind) =>
    Object.entries(tags).some(([key, value]) => value && OSM[kind]?.has(key + '=' + value)),
  );
  if (!kinds.length && tags.shop) kinds.push('shop');
  // a pavement or a farm track with a name is no place to hike unless the name says so
  if (['footway', 'track', 'cycleway'].includes(tags.highway) && !hikeByName(name)) return [];
  return withName(kinds, name);
}

/** What the name alone says, without any data. */
export function kindsOfName(name) {
  const rules = {
    restaurant:
      /\b(restaurant|grill|diner|pizza|pizzeria|bbq|barbecue|kitchen|bistro|steakhouse|sushi|taqueria|supper club|eatery)\b/i,
    cafe: /\b(caf[eé]|coffee|bakery|roasters?|espresso|ice cream|custard|creamery)\b/i,
    bar: /\b(bar|pub|tavern|brewery|brewing|taproom|winery|distillery|saloon)\b/i,
    museum: /\b(museum|gallery|historical society)\b/i,
    lodging: /\b(hotel|motel|inn|lodge|resort|suites|hostel|bed (and|&) breakfast)\b/i,
    camping: /\b(campground|rv park)\b/i,
    park: /\bpark\b/i,
  };
  const kinds = KINDS.filter((kind) => rules[kind]?.test(name));
  if (hikeByName(name) && !kinds.includes('hike')) kinds.push('hike');
  return kinds;
}
