/** Different ways to write the same word. */
const SPELLED_OUT: ReadonlyMap<string, string> = new Map(
  Object.entries({
    mt: 'mount',
    mtn: 'mountain',
    st: 'saint',
    ft: 'fort',
    natl: 'national',
    nat: 'national',
    n: 'north',
    s: 'south',
    e: 'east',
    w: 'west',
    rd: 'road',
    ave: 'avenue',
    co: 'county',
    cty: 'county',
    ctr: 'center',
    centre: 'center',
    theatre: 'theater',
    th: 'trailhead',
    rec: 'recreation',
    campgrounds: 'campground',
  }),
);
/** Words that are left out as often as not. */
const SMALL = new Set(['the', 'and', 'of', 'at', 'in', 'a', 'an', 'on', 'llc', 'inc', 'company']);

const ACCENTS = /[\u0300-\u036f]/g;
const APOSTROPHES = /['`\u00b4\u2018\u2019]/g;
/** Punctuation and spaces; the letters of every script stay. */
const BETWEEN_WORDS = /[\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\u3000]+/; // eslint-disable-line no-control-regex

/** The words of a name for comparing it: without case, accents, punctuation and small words. */
export function wordsOf(name: string): ReadonlySet<string> {
  const plain = name
    .normalize('NFD')
    .replace(ACCENTS, '')
    .toLowerCase()
    .replace(APOSTROPHES, '')
    .replace(/\btrail head\b/g, 'trailhead')
    .replace(/\bsna\b/g, 'natural area')
    // Wisconsin and Minnesota call the same thing by two names, and maps leave out either half.
    .replace(/\b(?:state )?(?:scientific (?:and|&) )?natural area\b/g, 'natural area');
  const words = plain
    .split(BETWEEN_WORDS)
    .map((word) => SPELLED_OUT.get(word) ?? word)
    .filter((word) => word !== '' && !SMALL.has(word));
  return new Set(words);
}

/**
 * How alike two names are, from 0 to 1: twice the weight of the words they share over the weight of
 * all words of both (Dice's coefficient). Rare words weigh more.
 */
export function similarity(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
  weightOf: (word: string) => number,
): number {
  let shared = 0;
  let all = 0;
  for (const word of a) {
    const weight = weightOf(word);
    all += weight;
    if (b.has(word)) shared += 2 * weight;
  }
  for (const word of b) all += weightOf(word);
  return all === 0 ? 0 : shared / all;
}
