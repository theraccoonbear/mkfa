// The kinds of #208 for its scripts. The mapping itself went into the build of the files.
import { PLACE_KINDS } from '../../packages/core/src/saved-places/kinds.ts';
import { hikeByName } from '../../packages/core/tools/places/kinds.ts';

export { PLACE_KINDS as KINDS };
export { isOutdoors, kindsOfOsm, kindsOfOverture } from '../../packages/core/tools/places/kinds.ts';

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
  const kinds = PLACE_KINDS.filter((kind) => rules[kind]?.test(name));
  if (hikeByName(name) && !kinds.includes('hike')) kinds.push('hike');
  return kinds;
}
