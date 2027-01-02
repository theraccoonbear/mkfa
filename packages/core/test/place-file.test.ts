import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { distance } from '../src/index.ts';
import type { Outline } from '../src/land/outline.ts';
import {
  joinPlaceData,
  matchPlace,
  PLACE_KINDS,
  placeDataOf,
  placeFileVersion,
  readPlaceFile,
  readPlaceFileInSteps,
  type KnownPlace,
  type PlaceData,
} from '../src/saved-places/index.ts';
import { wordsOf } from '../src/saved-places/names.ts';
import {
  kindsOfOsm,
  kindsOfOverture,
  missingCategories,
  outdoorsOnly,
} from '../tools/places/kinds.ts';
import { packPlaces, withoutRepeats } from '../tools/places/pack.ts';
import { random as seeded } from './flaky.ts';

const AREA: Outline = [
  [
    [
      [-94, 44],
      [-90, 44],
      [-90, 47],
      [-94, 47],
      [-94, 44],
    ],
  ],
];
const WORDS = ['Oak', 'Café', 'Lake', 'Trail', '湖', 'Saint', 'Park', 'Blue', "Joe's", 'Inn'];
const random = seeded(209);
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
const places = Array.from({ length: 3000 }, (): KnownPlace => ({
  name: `${pick(WORDS)} ${pick(WORDS)} ${Math.floor(random() * 400)}`,
  lat: 44 + 3 * random(),
  lon: -94 + 4 * random(),
  kinds: PLACE_KINDS.filter(() => random() < 0.2),
}));
const about = { source: 'Made up', date: '2027-01-01', outlines: [AREA] };
const bytes = packPlaces(places, about);
const file = readPlaceFile(bytes);
const list = placeDataOf(places, [AREA], 'list');

/** What is found, without the rounding of the positions. */
const found = (some: Iterable<KnownPlace>) =>
  [...some].map(({ name, kinds, lat }) => `${name} ${kinds.join()} ${lat.toFixed(3)}`).sort();

describe('a file of places', () => {
  test('gives the same places as a list of them, near a position and by name', () => {
    for (let i = 0; i < 200; i += 1) {
      const at = { lat: 43.9 + 3.2 * random(), lon: -94.1 + 4.2 * random() };
      const words = wordsOf(pick(places).name);
      const near = [...file.near(at, 12_000, words)];
      // the rounding can move a place over the edge of the circle
      const edge = (place: KnownPlace) => Math.abs(distance(at, place) - 12_000) < 1;
      const inside = (some: Iterable<KnownPlace>) => found([...some].filter((p) => !edge(p)));
      expect(inside(near)).toEqual(inside(list.near(at, 12_000, words)));
      expect(found(file.named(words))).toEqual(found(list.named(words)));
      expect(file.named(words)).not.toEqual([]);
    }
  });

  test('keeps positions within a metre, kinds, and the source', () => {
    for (const place of places.slice(0, 200)) {
      const same = [...file.near(place, 1, wordsOf(place.name))].filter(
        ({ name }) => name === place.name,
      );
      expect(same).toContainEqual(
        expect.objectContaining({ kinds: place.kinds, source: 'Made up' }),
      );
    }
  });

  test('knows how many names have a word', () => {
    expect(file.names).toBe(3000);
    const all = new Set(places.flatMap(({ name }) => [...wordsOf(name)]));
    for (const word of [...all, 'not there', '', '!', 'zzz', '\uffff'])
      expect([word, file.namesWith(word)]).toEqual([word, list.namesWith(word)]);
    expect([...file.named(new Set(['oak', 'zyzzyva']))]).toEqual([]);
    expect([...file.named(new Set())]).toEqual([]);
  });

  test('has the covered area', () => {
    expect(file.metresToArea({ lat: 45, lon: -92 })).toBe(0);
    const south = { lat: 43.9, lon: -92 };
    expect(file.metresToArea(south)).toBeCloseTo(list.metresToArea(south), 6);
  });

  test('has the same bytes for the same places, and another version for others', () => {
    expect(packPlaces(places.toReversed(), about).equals(bytes)).toBe(true);
    expect(readPlaceFile(packPlaces(places.slice(1), about)).version).not.toBe(file.version);
  });

  test('can be read from the middle of a buffer', () => {
    const inside = new Uint8Array(bytes.length + 3);
    inside.set(bytes, 3);
    expect(readPlaceFile(inside.subarray(3)).version).toBe(file.version);
  });

  test('is read in steps, which do the slow part of a lookup ahead', () => {
    const steps = readPlaceFileInSteps(bytes);
    let pauses = 0;
    let step = steps.next();
    for (; !step.done; step = steps.next()) pauses += 1;
    expect(pauses).toBeGreaterThan(bytes.length / 100_000);
    const stepped = step.value;
    expect(stepped.version).toBe(file.version);
    expect(placeFileVersion(bytes)).toBe(file.version);
    const at = { lat: 45.1, lon: -92.1 };
    for (const near of [undefined, { at, metres: 12_000 }]) {
      const words = wordsOf(pick(places).name);
      const pausesAhead = [...(stepped.prepare?.(words, near) ?? [])].length;
      expect(pausesAhead).toBeGreaterThan(0);
      // Nothing is left to unpack.
      expect([...(stepped.prepare?.(words, near) ?? [])]).toEqual([]);
      const some = near ? stepped.near(at, near.metres, words) : stepped.named(words);
      const same = near ? file.near(at, near.metres, words) : file.named(words);
      expect(found(some)).toEqual(found(same));
    }
  });

  test('something else is refused', () => {
    expect(() => readPlaceFile(new Uint8Array(100))).toThrow('not a place file');
  });
});

test('several files are looked up as one', () => {
  const one = placeDataOf(
    [{ name: 'Oak Inn', lat: 45, lon: -92, kinds: ['lodging'] }],
    [AREA],
    'a',
  );
  const two = placeDataOf([{ name: 'Oak Park', lat: 45, lon: -92, kinds: ['park'] }], [AREA], 'b');
  const both = joinPlaceData([one, two]);
  expect(both).toMatchObject({ version: 'a+b', names: 2 });
  expect(both.namesWith('oak')).toBe(2);
  expect([...both.near({ lat: 45, lon: -92 }, 10, new Set(['oak']))]).toHaveLength(2);
  expect([...both.named(new Set(['oak', 'park']))].map(({ name }) => name)).toEqual(['Oak Park']);
  expect(both.metresToArea({ lat: 45, lon: -92 })).toBe(0);
});

test('parts of a trail within a kilometre are one place, others stay', () => {
  const part = (lat: number, kinds: KnownPlace['kinds'] = ['hike']) => ({
    name: 'Oak Trail',
    lat,
    lon: -92,
    kinds,
  });
  const kept = withoutRepeats([part(45), part(45.005), part(45.02), part(45, ['park'])]);
  expect(kept.map(({ lat }) => lat)).toEqual([45, 45.02, 45]);
});

describe('categories', () => {
  // as the sources had them for these places on 2026-12-16 and 2026-12-30
  test('of Overture', () => {
    const cafe = { name: 'Seward Cafe', tp: 'cafe', bc: 'cafe', l0: 'food_and_drink' };
    expect(kindsOfOverture(cafe)).toEqual(['cafe']);
    expect(kindsOfOverture({ name: 'Some Bank', tp: 'bank', bc: 'bank' })).toEqual([]);
  });

  test('of OpenStreetMap', () => {
    expect(kindsOfOsm({ leisure: 'park' }, 'Atwater Park')).toEqual(['park']);
    expect(kindsOfOsm({ leisure: 'park' }, 'Big Bay State Park')).toEqual(['park', 'hike']);
    expect(kindsOfOsm({ highway: 'footway' }, 'Main Street Sidewalk')).toEqual([]);
  });

  test('of businesses are left out of the outdoor file', () => {
    expect(outdoorsOnly(['camping', 'lodging', 'hike'])).toEqual(['camping', 'hike']);
  });

  test('that are gone are named', () => {
    const missing = missingCategories([{ name: 'Seward Cafe', tp: 'cafe', bc: 'cafe' }]);
    expect(missing).toContain('restaurant');
    expect(missing).not.toContain('cafe');
  });
});

describe('the files that come with the app', () => {
  const read = (name: string): PlaceData =>
    readPlaceFile(
      readFileSync(new URL(`../../../apps/mobile/assets/places/${name}.places`, import.meta.url)),
    );
  const data = joinPlaceData([read('businesses'), read('outdoors')]);

  // Names, positions and kinds of PAD-US 4.1 and Wikivoyage, from
  // scripts/research/place-data-reference.json.
  test.each([
    {
      name: 'Big Bay State Park',
      lat: 46.7998,
      lon: -90.6866,
      kind: 'hike',
      from: 'OpenStreetMap',
    },
    { name: 'Atwater Park', lat: 43.0901, lon: -87.8736, kind: 'park', from: 'OpenStreetMap' },
    { name: 'Seward Cafe', lat: 44.9626, lon: -93.2412, kind: 'cafe', from: 'Overture Maps' },
  ])('know $name', ({ name, lat, lon, kind, from }) => {
    const match = matchPlace({ name, position: { lat, lon } }, data);
    expect(match.result).toBe('matched');
    expect(match.kinds).toContain(kind);
    expect(match.candidates[0]?.place.source).toBe(from);
  });

  test('cover Madison and Duluth, but not Chicago', () => {
    expect(data.metresToArea({ lat: 43.0731, lon: -89.4012 })).toBe(0);
    expect(data.metresToArea({ lat: 46.7867, lon: -92.1005 })).toBe(0);
    expect(data.metresToArea({ lat: 41.8781, lon: -87.6298 })).toBeGreaterThan(50_000);
  });
});
