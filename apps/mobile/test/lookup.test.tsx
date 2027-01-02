import { knownKinds } from '@mkfa/core/saved-places';
import { act, render, screen } from '@testing-library/react-native';
import { describeKinds } from '../src/places/kindText';
import { startLookup, useLookup, type LookupState } from '../src/places/lookup';
import { LookupNotice } from '../src/places/LookupNotice';
import type { Fact, Lookup, LookupStore, PlaceToLookUp } from '../src/places/store';

// Not imported: with the types of Node, those of the app would change.
const { readFileSync } = jest.requireActual<{ readFileSync(path: string): Uint8Array }>('node:fs');
const files = ['businesses', 'outdoors'].map((name) =>
  Uint8Array.from(readFileSync(`assets/places/${name}.places`)),
);
let mockRead: () => Promise<readonly Uint8Array[]>;
jest.mock('../src/places/data', () => ({ readPlaceFiles: () => mockRead() }));

const at = (source: string, lat: number, lon: number): Fact => ({
  ...{ source, lat, lon, address: null, kinds: null },
});
const saved = (id: number, name: string, more: Partial<PlaceToLookUp> = {}): PlaceToLookUp => ({
  ...{ id, name, cellId: null, facts: [], version: null },
  ...more,
});
// Names, kinds and positions of Wikivoyage and PAD-US 4.1, from
// scripts/research/place-data-reference.json. The cells are those of s2sphere 0.2.5 at level 12,
// which are about 2 km wide. Wrigley Field is Google's own example of an address, in Chicago.
const CAFE = { lat: 44.9626, lon: -93.2412, cellId: '52b32d5000000000' };
const PARK_CELL = '52a901b000000000';
const FIELD_CELL = '880fd3b2e59adf21';

/** As the store on the phone: later results take the place of earlier ones. */
function storeOf(...places: PlaceToLookUp[]) {
  const results = new Map<number, Lookup>();
  const store: LookupStore = {
    toLookUp: async () =>
      places.map((place) => {
        const { version = place.version, facts = [] } = results.get(place.id) ?? {};
        return { ...place, version, facts: [...place.facts, ...facts] };
      }),
    storeLookups: async (lookups) => {
      for (const lookup of lookups) results.set(lookup.place, lookup);
    },
  };
  const write = jest.spyOn(store, 'storeLookups');
  return { store, places, results, write };
}

beforeEach(() => {
  mockRead = async () => files;
});

test('a place is found by the cell in its address, and the result says why one is not', async () => {
  const fetcher = jest.spyOn(globalThis, 'fetch');
  const { store, results } = storeOf(
    saved(1, 'Seward Cafe', { cellId: CAFE.cellId }),
    saved(2, 'Big Bay State Park', { cellId: PARK_CELL }),
    saved(3, 'Wrigley Field', { cellId: FIELD_CELL }),
    saved(4, 'Seward Cafe'),
    saved(5, 'Zyzzyva Qwertz Trailhead', { cellId: PARK_CELL }),
    saved(6, 'Zyzzyva Qwertz', { cellId: PARK_CELL }),
  );
  await startLookup(store);
  expect([...results.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  const [cafe, park, field, somewhere, trailhead, unknown] = [1, 2, 3, 4, 5, 6].map((id) =>
    results.get(id),
  );
  expect(cafe).toMatchObject({ state: 'matched', facts: [{ source: 'data', kinds: ['cafe'] }] });
  expect(cafe?.candidates[0]).toMatchObject({ name: 'Seward Cafe', source: 'Overture Maps' });
  expect(Math.abs((cafe?.facts[0]?.lat ?? 0) - CAFE.lat)).toBeLessThan(0.005);
  expect(Math.abs((cafe?.facts[0]?.lon ?? 0) - CAFE.lon)).toBeLessThan(0.005);
  expect(park?.state).toBe('matched');
  expect(park?.facts[0]?.kinds).toContain('hike');
  expect(field).toMatchObject({ state: 'outside', facts: [] });
  // By the name alone it is never more than a guess.
  expect(somewhere).toMatchObject({ state: 'position unknown', facts: [] });
  expect(somewhere?.candidates[0]?.name).toBe('Seward Cafe');
  const fromName = { source: 'name', kinds: ['hike'], lat: null, lon: null };
  expect(trailhead).toMatchObject({ state: 'none', facts: [fromName] });
  expect(unknown).toMatchObject({ state: 'none', facts: [] });
  expect(fetcher).not.toHaveBeenCalled();
});

test('an exact position is used and never replaced', async () => {
  const pin = at('map', CAFE.lat, CAFE.lon);
  const { store, results } = storeOf(
    saved(1, 'Seward Cafe', { cellId: FIELD_CELL, facts: [pin] }),
    // What the user says about the position goes before the map.
    saved(2, 'Seward Cafe', { facts: [pin, at('user', 41.9484, -87.6553)] }),
  );
  await startLookup(store);
  const found = { source: 'data', kinds: ['cafe'], lat: null, lon: null };
  expect(results.get(1)).toMatchObject({ state: 'matched', facts: [found] });
  expect(results.get(2)).toMatchObject({ state: 'outside', facts: [] });
});

test('a place saved from the map is looked up too, and what the map or the user says stays', async () => {
  const { lat, lon } = CAFE;
  const bar = { ...at('map', lat, lon), kinds: ['bar'] };
  const { store, results } = storeOf(
    saved(1, 'Seward Cafe', { facts: [bar] }),
    // A point that was held, without a name.
    { ...saved(2, '', { facts: [at('user', lat, lon)] }), name: null },
  );
  await startLookup(store);
  expect(results.get(1)).toMatchObject({ state: 'matched', facts: [{ source: 'data' }] });
  expect(results.get(2)).toMatchObject({ state: 'none', facts: [], candidates: [] });
  const [place] = await store.toLookUp();
  expect(place?.facts[0]).toEqual(bar);
  expect(knownKinds(place?.facts ?? [])).toEqual(['bar', 'cafe']);
});

test('only what is new or has changed is looked up again', async () => {
  const { store, places, write } = storeOf(
    saved(1, 'Seward Cafe', { cellId: CAFE.cellId }),
    saved(2, 'Wrigley Field', { cellId: FIELD_CELL }),
  );
  const again = async () => {
    write.mockClear();
    await startLookup(store);
    return write.mock.calls.flatMap(([lookups]) => lookups.map(({ place }) => place)).sort();
  };
  expect(await again()).toEqual([1, 2]);
  expect(await again()).toEqual([]);
  places.push(saved(3, 'Big Bay State Park', { cellId: PARK_CELL }));
  expect(await again()).toEqual([3]);
  places[1] = saved(2, 'Wrigley Field', { facts: [at('map', 41.9484, -87.6553)] });
  expect(await again()).toEqual([2]);
  places[0] = saved(1, 'Seward Community Cafe', { cellId: CAFE.cellId });
  expect(await again()).toEqual([1]);
  // Other data: here one file instead of two.
  mockRead = async () => files.slice(0, 1);
  expect(await again()).toEqual([1, 2, 3]);
});

test('a place that is added during the lookup is looked up too', async () => {
  const { store, places, results } = storeOf(saved(1, 'Seward Cafe', { cellId: CAFE.cellId }));
  const running = startLookup(store);
  places.push(saved(2, 'Wrigley Field', { cellId: FIELD_CELL }));
  await startLookup(store);
  await running;
  expect([...results.keys()]).toEqual([1, 2]);
});

test('the screen says what is going on, and everything else has its turn meanwhile', async () => {
  const states: LookupState[] = [];
  const Watch = () => {
    states.push(useLookup());
    return <LookupNotice />;
  };
  await render(<Watch />);
  let turns = 0;
  const timer = setInterval(() => (turns += 1), 1);
  const { store } = storeOf(saved(1, 'Seward Cafe'), saved(2, 'Big Bay State Park'));
  await act(() => startLookup(store));
  clearInterval(timer);
  expect(turns).toBeGreaterThan(3);
  expect(states.some((one) => one.state === 'running' && one.left === 2)).toBe(true);
  expect(states.at(-1)).toEqual({ state: 'idle' });

  const log = jest.spyOn(console, 'error');
  mockRead = () => Promise.reject(new Error('secret'));
  await act(() => startLookup(storeOf(saved(1, 'Seward Cafe')).store));
  expect(screen.getByText(/could not be looked up/)).toBeTruthy();
  expect(log).not.toHaveBeenCalled();
});

describe('the kinds in words', () => {
  const candidate = { name: 'Oak Cafe', kinds: ['cafe', 'bar'], lat: 45, lon: -92, source: 'X' };
  const fact = (source: string, ...kinds: string[]): Fact => ({
    ...{ source, lat: null, lon: null, address: null, kinds },
  });
  test.each([
    [
      'matched',
      [fact('data', 'cafe')],
      [candidate],
      'Café',
      'Found as “Oak Cafe” in the data of X.',
    ],
    [
      'suggested',
      [],
      [candidate],
      '',
      'Kind not known. Perhaps it is “Oak Cafe” (Café, Bar), but that is not certain.',
    ],
    ['none', [], [], '', 'Kind not known: not found in the place data.'],
    ['none', [fact('name', 'hike')], [], 'Place to hike', 'The kind is only from the name.'],
    ['none', [fact('map', 'bar', 'new kind')], [], 'Bar', 'The kind is from the map.'],
    [
      'none',
      [fact('map', 'park'), fact('name', 'hike')],
      [],
      'Park, Place to hike',
      'The kind is from the map.',
    ],
    [
      'none',
      [fact('name', 'hike'), fact('user', 'water')],
      [],
      'Water',
      'The kind is the one you chose.',
    ],
    ['outside', [], [], '', 'Kind not known: it seems to be outside Minnesota and Wisconsin.'],
    ['position unknown', [], [], '', 'Kind not known, because its position is not.'],
    [null, [], [], '', 'Kind not looked up yet.'],
  ])('%s', (lookup, facts, candidates, kinds, note) => {
    expect(describeKinds({ lookup, facts, candidates, corrections: {} })).toEqual({ kinds, note });
  });
});
