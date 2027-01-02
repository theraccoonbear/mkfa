import { lookups, savedPlaces } from '../src/places/store';

// Made-up places.
const mockTexts = [
  { place: 1, text: 'Example Bakery\nhttps://maps.app.goo.gl/AbCdEf123456' },
  { place: 2, text: 'https://maps.app.goo.gl/AbCdEf654321' },
  { place: 3, text: 'Dropped pin\nhttps://maps.google.com/?q=43.418,-89.745' },
];
const mockDescribed: unknown[] = [];
const mockOrder: string[] = [];
const mockStored: unknown[] = [];
jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    unread: async () => mockTexts,
    describe: async (...known: unknown[]) => {
      mockDescribed.push(known);
      mockOrder.push('describe');
    },
    places: async () => {
      mockOrder.push('places');
      return [];
    },
    toLookUp: async () => [{ id: 1, facts: [{ source: 'map', kinds: '["cafe"]' }] }],
    storeLookups: async (...stored: unknown[]) => void mockStored.push(stored),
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

test('lists within a place to look up and within a result are JSON in the store', async () => {
  expect(await lookups?.toLookUp()).toEqual([
    { id: 1, facts: [{ source: 'map', kinds: ['cafe'] }] },
  ]);
  const candidate = { name: 'Oak Cafe', kinds: ['cafe'], lat: 45, lon: -92, source: 'X' };
  const fact = { source: 'data', lat: 45, lon: -92, address: null, kinds: ['cafe'] };
  const result = { place: 1, state: 'matched', version: 'v', confidence: 0.95 } as const;
  await lookups?.storeLookups([{ ...result, candidates: [candidate], facts: [fact] }]);
  expect(mockStored).toEqual([
    [
      [
        {
          ...result,
          candidates: '[{"name":"Oak Cafe","kinds":["cafe"],"lat":45,"lon":-92,"source":"X"}]',
          facts: [{ ...fact, kinds: '["cafe"]' }],
        },
      ],
    ],
  ]);
});
