import { savedPlaces } from '../src/places/store';

// Made-up places.
const mockTexts = [
  { place: 1, text: 'Example Bakery\nhttps://maps.app.goo.gl/AbCdEf123456' },
  { place: 2, text: 'https://maps.app.goo.gl/AbCdEf654321' },
  { place: 3, text: 'Dropped pin\nhttps://maps.google.com/?q=43.418,-89.745' },
];
const mockDescribed: unknown[] = [];
const mockOrder: string[] = [];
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
