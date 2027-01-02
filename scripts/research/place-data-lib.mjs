// Shared by the one-off research scripts of #208.

const RADIUS_M = 6_371_008.8;
const rad = (degrees) => (degrees * Math.PI) / 180;

/** Metres between two positions, on a sphere. */
export function distance(a, b) {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const quantile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

/** Repeatable random numbers from 0 to 1 (mulberry32). */
export function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SHORT = {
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
  sna: 'natural area',
  rec: 'recreation',
  campgrounds: 'campground',
};
const SMALL = new Set(['the', 'and', 'of', 'at', 'in', 'a', 'an', 'on', 'llc', 'inc', 'company']);

/** Words of a name without case, accents, punctuation and small words. */
export function words(name) {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘`´]/g, '')
    .replace(/\btrail head\b/g, 'trailhead')
    .replace(/\b(state )?(scientific (and|&) )?natural area\b/g, 'natural area')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .flatMap((word) => (SHORT[word] ?? word).split(' '))
    .filter((word) => word && !SMALL.has(word));
}

/** For choosing pairs of the same place: one name holds all words of the other. */
export function similarName(a, b) {
  const x = new Set(words(a));
  const y = new Set(words(b));
  if (!x.size || !y.size) return false;
  const common = [...x].filter((word) => y.has(word)).length;
  return common === Math.min(x.size, y.size) && common / Math.max(x.size, y.size) >= 0.5;
}
