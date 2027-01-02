import { savedPlaces } from '../src/places/store';

// Made-up places.
const mockTexts = [
  { place: 1, text: 'Example Bakery\nhttps://maps.app.goo.gl/AbCdEf123456' },
  { place: 2, text: 'https://maps.app.goo.gl/AbCdEf654321' },
  { place: 3, text: 'Dropped pin\nhttps://maps.google.com/?q=43.418,-89.745' },
];
const mockDescribed: unknown[] = [];
const mockSaved: unknown[] = [];
const mockOrder: string[] = [];
jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    unread: async () => mockTexts,
    describe: async (...known: unknown[]) => {
      mockDescribed.push(known);
      mockOrder.push('describe');
    },
    save: async (...given: unknown[]) => {
      mockSaved.push(given);
      return 5;
    },
    savedAt: async (...given: unknown[]) => given.length,
    places: async () => {
      mockOrder.push('places');
      return [];
    },
  }),
}));

test('shared texts are read before their list is shown, and nothing is written for one without a name', async () => {
  expect(await savedPlaces?.places(1)).toEqual([]);
  expect(mockDescribed).toEqual([
    [1, { name: 'Example Bakery', facts: [] }],
    [3, { name: 'Dropped pin', facts: [{ source: 'address', lat: 43.418, lon: -89.745 }] }],
  ]);
  expect(mockOrder).toEqual(['describe', 'describe', 'places']);
});

test('a place of the map goes to the store with its position, kind and address', async () => {
  const position = { lat: 43.418, lon: -89.745 };
  const url = 'https://www.google.com/maps/search/?api=1&query=43.418000%2C-89.745000';
  const named = { source: 'map', name: 'Example Cafe', kinds: ['cafe'], position } as const;
  const held = { source: 'user', kinds: [], position } as const;
  expect(await savedPlaces?.save(1, null, named)).toBe(5);
  await savedPlaces?.save(1, 5, held);
  expect(mockSaved).toEqual([
    [
      1,
      null,
      { name: 'Example Cafe', url, facts: [{ source: 'map', ...position, kinds: '["cafe"]' }] },
    ],
    [1, 5, { name: undefined, url, facts: [{ source: 'user', ...position, kinds: null }] }],
  ]);
  // Only what has a name on the map is looked for.
  expect(await savedPlaces?.savedAt(named)).toBe(3);
  expect(await savedPlaces?.savedAt(held)).toBeNull();
});
