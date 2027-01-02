import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  matchPlace,
  placeDataOf,
  readSavedList,
  SURE,
  type KnownPlace,
  type PlaceData,
} from '../src/saved-places/index.ts';
import { kindsByName } from '../src/saved-places/kinds.ts';
import { similarity, wordsOf } from '../src/saved-places/names.ts';
import { distance, type LatLon } from '../src/index.ts';
import type { Outline } from '../src/land/outline.ts';

const extract = JSON.parse(
  readFileSync(new URL('fixtures/places.json', import.meta.url), 'utf8'),
) as { names: number; words: Record<string, number>; places: KnownPlace[] };

/** A box as an outline. */
const box = (south: number, west: number, north: number, east: number): Outline => [
  [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
];
const BOTH_STATES = box(42.5, -97.3, 49.4, -86.8);

/** The pinned extract, with the weights that the words have in the whole data. */
function dataOf(area: Outline, version = 'extract', places = extract.places): PlaceData {
  const covered = ({ lat, lon }: LatLon) => data.metresToArea({ lat, lon }) === 0;
  const data = placeDataOf(places, [area], version);
  return {
    ...placeDataOf(places.filter(covered), [area], version),
    names: extract.names,
    namesWith: (word) => extract.words[word] ?? 0,
  };
}
const data = dataOf(BOTH_STATES);

// Name, position and kind as PAD-US 4.1 and Wikivoyage have them, from
// scripts/research/place-data-reference.json.
const BIG_BAY = { name: 'Big Bay State Park', lat: 46.7998, lon: -90.6866 };
const SEWARD_CAFE = { name: 'Seward Cafe', lat: 44.9626, lon: -93.2412 };
const WATER_TOWER_PARK = { name: 'Water Tower Park', lat: 45.3783, lon: -92.8852 };
const ST_JAMES_HOTEL = { name: 'St. James Hotel', lat: 44.566, lon: -92.5357 };
const BEAVER_ISLAND = { name: 'Beaver Island Trailhead', lat: 45.5434, lon: -94.1493 };

/** A hint that is off to the north, 3 km as the typical one unless said otherwise. */
const hintAt = ({ lat, lon }: LatLon, off = 3000) => ({
  nearLat: lat + off / 111_195,
  nearLon: lon,
});
const withHint = (place: typeof BIG_BAY, off?: number) => ({
  name: place.name,
  hint: hintAt(place, off),
});
const withPosition = ({ name, lat, lon }: typeof BIG_BAY) => ({ name, position: { lat, lon } });

describe('a place with a hint', () => {
  test.each([
    { ...BIG_BAY, kind: 'hike' },
    { ...SEWARD_CAFE, kind: 'cafe' },
  ])('is found with its kind and position: $name', ({ kind, ...place }) => {
    const match = matchPlace(withHint(place), data);
    expect(match).toMatchObject({ result: 'matched', kindsFrom: 'data' });
    expect(match.kinds).toContain(kind);
    expect(match.candidates[0]?.place.name).toBe(place.name);
    expect(match.candidates[0]?.confidence).toBeGreaterThanOrEqual(SURE);
    expect(distance(match.position as LatLon, place)).toBeLessThan(1000);
  });

  test('is only suggested when the name is not the same', () => {
    const match = matchPlace({ ...withHint(SEWARD_CAFE), name: 'Seward Community Cafe' }, data);
    expect(match).toMatchObject({ result: 'suggested', kinds: [] });
    expect(match.candidates[0]?.place.name).toBe('Seward Cafe');
    expect(match.candidates[0]?.confidence).toBeLessThan(SURE);
    expect(match.position).toBeUndefined();
  });

  test('is not found when nothing has such a name', () => {
    const match = matchPlace({ ...withHint(SEWARD_CAFE), name: 'Zyzzyva' }, data);
    expect(match).toMatchObject({ result: 'none', kinds: [], candidates: [] });
  });

  test('keeps the kind that its name says when it is not found', () => {
    const match = matchPlace(withHint({ ...BEAVER_ISLAND, name: 'Otter Creek Trailhead' }), data);
    expect(match).toMatchObject({ result: 'none', kinds: ['hike'], kindsFrom: 'name' });
  });

  test('has no position when places of its name lie apart, but the kind they share', () => {
    const apart = [
      { name: 'Corner Table', lat: 45, lon: -93, kinds: ['restaurant', 'bar'] as const },
      { name: 'Corner Table', lat: 45.05, lon: -93, kinds: ['restaurant'] as const },
    ];
    const match = matchPlace(
      { name: 'Corner Table', hint: { nearLat: 45.02, nearLon: -93 } },
      placeDataOf(apart, [BOTH_STATES], 'two'),
    );
    expect(match).toMatchObject({ result: 'matched', kinds: ['restaurant'] });
    expect(match.position).toBeUndefined();
    expect(match.candidates).toHaveLength(2);
  });
});

describe('a place with an exact position', () => {
  test('is found, and keeps the position given', () => {
    const match = matchPlace(withPosition(BIG_BAY), data);
    expect(match).toMatchObject({ result: 'matched', kindsFrom: 'data' });
    expect(match.kinds).toContain('hike');
    expect(match.position).toEqual({ lat: BIG_BAY.lat, lon: BIG_BAY.lon });
  });

  test('is not taken for one of the same name further off, as with a hint', () => {
    const elsewhere = (place?: KnownPlace) => place && distance(place, WATER_TOWER_PARK) > 5000;
    expect(elsewhere(matchPlace(withHint(WATER_TOWER_PARK, 0), data).candidates[0]?.place)).toBe(
      true,
    );
    const { candidates } = matchPlace(withPosition(WATER_TOWER_PARK), data);
    expect(candidates.map(({ place }) => place.name)).toEqual(['Water Tower Park and Dog Walk']);
  });

  test('goes before the hint', () => {
    const both = { ...withPosition(BIG_BAY), hint: hintAt(SEWARD_CAFE) };
    expect(matchPlace(both, data).result).toBe('matched');
  });
});

describe('a place without position and hint', () => {
  test('is never matched by its name alone, but those of its name are offered', () => {
    const match = matchPlace({ name: 'Seward Cafe' }, data);
    expect(match).toMatchObject({ result: 'position unknown', kinds: [] });
    expect(match.position).toBeUndefined();
    expect(match.candidates.map(({ place }) => place.name)).toEqual(['Seward Cafe']);
    const several = matchPlace({ name: 'Water Tower Park' }, data).candidates;
    expect(several.length).toBeGreaterThan(1);
  });
});

describe('the covered area', () => {
  /** Ends 5 km west of the St. James Hotel in Red Wing, which is on the border of the state. */
  const WEST = box(42.5, -97.3, 49.4, -92.6);
  const inMadison = { name: 'Seward Cafe', lat: 43.07, lon: -89.39 };

  test('far outside of it nothing is looked up', () => {
    const match = matchPlace(withHint(inMadison), dataOf(WEST));
    expect(match).toMatchObject({ result: 'outside', kinds: [], candidates: [] });
  });

  test('near the border a hint on the wrong side does not hide a place', () => {
    const inside = { name: 'Border Cafe', lat: 44.5, lon: -92.61, kinds: ['cafe'] as const };
    const saved = { name: 'Border Cafe', hint: { nearLat: 44.5, nearLon: -92.55 } };
    expect(matchPlace(saved, placeDataOf([inside], [WEST], 'border')).result).toBe('matched');
  });

  test('near the border a place that is not found can be outside, and is called that', () => {
    expect(matchPlace(withHint(ST_JAMES_HOTEL), dataOf(WEST)).result).toBe('outside');
  });

  test('a place is matched again, without a new import, when the area has grown', () => {
    const saved = withHint(ST_JAMES_HOTEL);
    const before = matchPlace(saved, dataOf(WEST, 'west'));
    const after = matchPlace(saved, dataOf(BOTH_STATES, 'both'));
    expect(before).toMatchObject({ result: 'outside', madeWith: { data: 'west' } });
    expect(after).toMatchObject({ result: 'matched', madeWith: { data: 'both' } });
    expect(distance(after.position as LatLon, ST_JAMES_HOTEL)).toBeLessThan(500);
  });
});

test('every saved place of a list gets a result, also without a match', () => {
  // the first address is the example of Google's documentation, see saved-places.test.ts
  const list = readSavedList(
    'Title,Note,URL,Tags,Comment\n' +
      'Wrigley Field,,https://www.google.com/maps/place/Wrigley+Field/data=!4m2!3m1!1s0x880fd3b2e59adf21:0x1cea3ee176ddd646,,\n' +
      'Seward Cafe,,https://www.google.com/maps/place/Seward+Cafe/data=!4m2!3m1!1s0x0:0x1,,\n',
  );
  if (typeof list === 'string') throw new Error(list);
  const results = list.entries.map(({ title, address }) => {
    const hint = address.kind === 'place' ? address.hint : undefined;
    return matchPlace({ name: title ?? '', hint }, data).result;
  });
  expect(results).toEqual(['outside', 'position unknown']);
});

describe('names', () => {
  const likeness = (a: string, b: string) => similarity(wordsOf(a), wordsOf(b), () => 1);

  test.each([
    ['St. Paul’s Café', 'Saint Pauls Cafe'],
    ['The Depot', 'Depot, Inc.'],
    ['Kellogg-Weaver Dunes SNA', 'Kellogg Weaver Dunes Scientific and Natural Area'],
    ['Waubesa Wetlands State Natural Area', 'Waubesa Wetlands SNA'],
    ['Willard Munger Trail Head', 'Willard Munger Trailhead'],
  ])('%s is the same as %s', (a, b) => {
    expect(likeness(a, b)).toBeCloseTo(1, 10);
  });

  test('names in another script are compared too', () => {
    expect(likeness('湖南飯店', '湖南飯店')).toBe(1);
    expect(likeness('湖南飯店', '四川飯店')).toBe(0);
  });

  test('a name without words is like nothing', () => {
    expect(likeness('???', '!!!')).toBe(0);
    expect(matchPlace({ name: '', hint: hintAt(SEWARD_CAFE) }, data).result).toBe('none');
  });

  test.each([
    ['Tettegouche State Park', ['hike', 'park']],
    ['Beaver Island Trailhead', ['hike']],
    ['Atwater Park', ['park']],
    ['Wisconsin Veterans Museum', ['museum']],
    ['Friends of Tettegouche State Park', []],
    ['Trailhead Bar & Grill', []],
    ['Trailhead Coffee', ['cafe']],
    ['Bremen Cafe', []],
    ['Park Place', []],
  ] as [string, string[]][])('the words of %s say %j', (name, kinds) => {
    expect(kindsByName(name)).toEqual(kinds);
  });
});
