import { describe, expect, test } from 'vitest';
import {
  byDistance,
  crossPlaces,
  knownKinds,
  knownPosition,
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
