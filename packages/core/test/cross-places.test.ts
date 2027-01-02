import { describe, expect, test } from 'vitest';
import {
  byDistance,
  crossPlaces,
  knownKinds,
  knownPosition,
  withinBox,
  type Box,
  type Choice,
  type CrossablePlace,
  type KnownFact,
  type PlaceKind,
} from '../src/saved-places/index.ts';

const [GO, FAVOURITES] = [1, 2];
const fact = (source: string, kinds: string[] | null, lat?: number, lon?: number): KnownFact => ({
  ...{ source, kinds, lat: lat ?? null, lon: lon ?? null },
});
interface Named extends CrossablePlace {
  readonly name: string;
}
const place = (
  name: string,
  lists: number[],
  lookup: string | null,
  facts: KnownFact[] = [],
  ...candidates: string[][]
): Named => ({ name, lists, lookup, facts, candidates: candidates.map((kinds) => ({ kinds })) });
const matched = (name: string, lists: number[], ...kinds: string[]) =>
  place(name, lists, 'matched', [fact('data', kinds)], kinds);

const places = [
  matched('diner', [GO], 'restaurant'),
  matched('pub', [GO, FAVOURITES], 'restaurant', 'bar'),
  matched('taproom', [FAVOURITES], 'bar'),
  matched('woods', [GO, FAVOURITES], 'hike'),
  place('maybe a diner', [GO], 'suggested', [], ['cafe'], ['restaurant']),
  place('maybe a shop', [FAVOURITES], 'suggested', [], ['shop']),
  place('nobody knows', [GO, FAVOURITES], 'none'),
  place('new', [FAVOURITES], null),
  place('far away', [GO], 'outside'),
];
const choose = (
  lists: number[],
  kinds: PlaceKind[],
  listMode: Choice['listMode'] = 'any',
  kindMode: Choice['kindMode'] = 'any',
) => {
  const choice = { lists: new Set(lists), kinds: new Set(kinds), listMode, kindMode };
  const { found, suggested, unknown, outside } = crossPlaces(places, choice);
  return [found, suggested, unknown, outside].map((some) => some.map(({ name }) => name));
};

// The expected places are worked out by hand from the table above.
describe('lists crossed with kinds', () => {
  const BOTH = [GO, FAVOURITES];
  const FOOD: PlaceKind[] = ['restaurant', 'bar'];
  test('one list and one kind', () => {
    expect(choose([GO], ['restaurant'])).toEqual([
      ['diner', 'pub'],
      ['maybe a diner'],
      ['nobody knows'],
      ['far away'],
    ]);
    expect(choose([FAVOURITES], ['hike'])).toEqual([
      ['woods'],
      [],
      ['maybe a shop', 'nobody knows', 'new'],
      [],
    ]);
  });

  test('any list, any kind', () => {
    expect(choose(BOTH, FOOD)).toEqual([
      ['diner', 'pub', 'taproom'],
      ['maybe a diner'],
      ['maybe a shop', 'nobody knows', 'new'],
      ['far away'],
    ]);
  });
  test('any list, all kinds', () => {
    expect(choose(BOTH, FOOD, 'any', 'all')).toEqual([
      ['pub'],
      [],
      ['maybe a diner', 'maybe a shop', 'nobody knows', 'new'],
      ['far away'],
    ]);
  });
  test('all lists, any kind', () => {
    expect(choose(BOTH, FOOD, 'all', 'any')).toEqual([['pub'], [], ['nobody knows'], []]);
    expect(choose(BOTH, ['bar', 'hike'], 'all', 'any')[0]).toEqual(['pub', 'woods']);
  });
  test('all lists, all kinds', () => {
    expect(choose(BOTH, FOOD, 'all', 'all')).toEqual([['pub'], [], ['nobody knows'], []]);
    expect(choose(BOTH, ['bar', 'hike'], 'all', 'all')[0]).toEqual([]);
  });

  test('nothing chosen is no condition', () => {
    const everything = places.map(({ name }) => name);
    for (const mode of ['any', 'all'] as const)
      expect(choose([], [], mode, mode)).toEqual([everything, [], [], []]);
    expect(choose([], ['hike'])[0]).toEqual(['woods']);
    expect(choose(BOTH, [], 'all')[0]).toEqual(['pub', 'woods', 'nobody knows']);
  });
});

describe('what counts as the kind', () => {
  const groupOf = (one: Named, ...kinds: PlaceKind[]) => {
    const choice = { lists: new Set<number>(), kinds: new Set(kinds) };
    const crossed = crossPlaces([one], { ...choice, listMode: 'any', kindMode: 'all' });
    return Object.entries(crossed).find(([, some]) => some.length > 0)?.[0];
  };

  test('a kind from the name counts, and does not hide a suggestion', () => {
    const named = place('x', [GO], 'suggested', [fact('name', ['cafe'])], ['cafe', 'bar']);
    expect(groupOf(named, 'cafe')).toBe('found');
    expect(groupOf(named, 'bar')).toBe('suggested');
    expect(groupOf(named, 'hike')).toBeUndefined();
  });

  test('what the map or the user says is settled, whatever is suggested', () => {
    for (const source of ['map', 'user'])
      expect(
        groupOf(place('x', [GO], 'suggested', [fact(source, ['bar'])], ['cafe']), 'cafe'),
      ).toBeUndefined();
    const corrected = [fact('data', ['cafe']), fact('user', ['bar'])];
    expect(knownKinds(corrected)).toEqual(['bar']);
    expect(groupOf(place('x', [GO], 'matched', corrected, ['cafe']), 'cafe')).toBeUndefined();
    expect(knownKinds([fact('data', ['cafe']), fact('map', ['cafe', 'bar'])])).toEqual([
      'cafe',
      'bar',
    ]);
  });

  test('a source that says nothing about the kind settles nothing', () => {
    const pin = place('x', [GO], 'none', [fact('address', null, 45, -92), fact('map', [])]);
    expect(groupOf(pin, 'bar')).toBe('unknown');
  });
});

describe('the area of a map', () => {
  const at = (name: string, lat: number, lon: number) => ({
    name,
    facts: [fact('data', ['hike'], lat, lon)],
  });
  const split = (places: { name: string; facts: KnownFact[] }[], box: Box) => {
    const { inside, unplaced } = withinBox(places, box);
    return [inside, unplaced].map((some) => some.map(({ name }) => name));
  };

  test('takes what is in it, and sets apart what has no exact position', () => {
    const places = [
      at('in the middle', 45, -92),
      at('on the corner', 44, -93),
      at('north of it', 46.1, -92),
      at('south of it', 43.9, -92),
      at('west of it', 45, -93.1),
      at('east of it', 45, -90.9),
      { name: 'somewhere', facts: [fact('name', ['hike'])] },
    ];
    expect(split(places, [-93, 44, -91, 46])).toEqual([
      ['in the middle', 'on the corner'],
      ['somewhere'],
    ]);
  });

  test('can lie across the antimeridian, however the map counts there', () => {
    const places = [at('Fiji', -17.8, 178), at('Samoa', -13.8, -172), at('Hawaii', 20, -156)];
    for (const box of [
      [170, -30, 200, 30],
      [170, -30, -160, 30],
      [-190, -30, -160, 30],
    ] as const)
      expect(split(places, box)[0]).toEqual(['Fiji', 'Samoa']);
  });
});

describe('the distance', () => {
  test('is from the best exact position, and places without one come last', () => {
    const user = fact('user', null, 45, -92);
    const data = fact('data', ['bar'], 46, -92);
    const address = fact('address', null, 47, -92);
    expect(knownPosition([address, data, user])).toEqual({ lat: 45, lon: -92 });
    expect(knownPosition([data, address])).toEqual({ lat: 47, lon: -92 });
    expect(knownPosition([fact('name', ['bar'])])).toBeUndefined();
    const sorted = byDistance(
      [
        { name: 'none', facts: [] },
        { name: 'far', facts: [data] },
        { name: 'none either', facts: [] },
        { name: 'near', facts: [data, user] },
      ],
      { lat: 44, lon: -92 },
    );
    expect(sorted.map(({ place: { name } }) => name)).toEqual([
      'near',
      'far',
      'none',
      'none either',
    ]);
    // A degree of latitude there is 111.1 km long (WGS84).
    expect((sorted[0]?.metres ?? 0) / 1000).toBeCloseTo(111.1, 0);
    expect(sorted[2]?.metres).toBeUndefined();
  });
});
