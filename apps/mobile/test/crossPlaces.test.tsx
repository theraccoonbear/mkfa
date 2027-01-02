import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { askPosition } from '../src/land/position';
import { readAll } from '../src/places/allPlaces';
import type { Fact, SavedPlaces, StoredPlace } from '../src/places/store';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../src/land/position', () => ({ askPosition: jest.fn() }));
jest.mock('../src/setting', () => ({
  readSetting: () => undefined,
  writeSetting: () => undefined,
}));

// Everything here is made up.
const fact = (source: string, kinds: string[] | null, lat?: number): Fact => ({
  ...{ source, kinds, address: null, lat: lat ?? null, lon: lat === undefined ? null : -92 },
});
const candidate = (name: string, ...kinds: string[]) => ({
  ...{ name, kinds, lat: 45, lon: -92, source: 'Overture Maps' },
});
const place = (id: number, title: string, more: Partial<StoredPlace> = {}): StoredPlace => ({
  ...{ id, title, note: null, tags: [], comment: null, lookup: 'none', candidates: [], facts: [] },
  ...{ url: `https://www.google.com/maps/place/${id}`, text: null, corrections: {}, offered: [] },
  ...more,
});
const matched = (id: number, title: string, lat: number, ...kinds: string[]) =>
  place(id, title, {
    ...{
      lookup: 'matched',
      facts: [fact('data', kinds, lat)],
      candidates: [candidate(title, ...kinds)],
    },
  });

const pub = matched(2, 'Blue Pub', 45.5, 'restaurant', 'bar');
const GO = [
  matched(1, 'Zoo Diner', 45.1, 'restaurant'),
  pub,
  place(3, 'maybe Diner', { lookup: 'suggested', candidates: [candidate('Diner', 'restaurant')] }),
  place(4, 'Nobody Knows'),
  place(5, 'Far Away', { lookup: 'outside' }),
  matched(6, 'Oak Woods', 45.2, 'hike'),
];
const FAVOURITES = [{ ...pub, note: 'Good pie' }, matched(7, 'Elm Trail', 45.3, 'hike')];
const store = {
  lists: async () => ({
    lists: [
      {
        id: 1,
        name: 'Want to go',
        description: null,
        exportedAt: null,
        origin: 'export' as const,
        places: GO.length,
      },
      {
        id: 2,
        name: 'Favorites',
        description: null,
        exportedAt: null,
        origin: 'export' as const,
        places: FAVOURITES.length,
      },
    ],
    damagedFiles: 0,
  }),
  places: async (list: number) => (list === 1 ? GO : FAVOURITES),
} as Partial<SavedPlaces> as SavedPlaces;

const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
const start = async () => {
  // The choice is kept in the module until the app ends: each test has a start of its own.
  const { CrossScreen } = jest.requireActual<typeof import('../src/places/CrossScreen')>(
    '../src/places/CrossScreen',
  );
  const view = await render(
    <CrossScreen
      store={store}
      back={() => undefined}
      openMap={() => undefined}
      locate={() => undefined}
    />,
  );
  await wait();
  return view;
};
const toggle = (name: string | RegExp) => fireEvent.press(screen.getByRole('checkbox', { name }));
const pick = async (name: string) => {
  await fireEvent.press(screen.getByRole('radio', { name }));
  await wait();
};
const TITLES = /^(Zoo Diner|Blue Pub|maybe Diner|Nobody Knows|Far Away|Oak Woods|Elm Trail)$/;
const titles = () => screen.queryAllByText(TITLES).map(({ props }) => String(props.children));

test('a place in two lists is there once, with what each says', async () => {
  const { places } = await readAll(store);
  expect(places.map(({ title }) => title)).toEqual([
    ...[
      'Blue Pub',
      'Elm Trail',
      'Far Away',
      'maybe Diner',
      'Nobody Knows',
      'Oak Woods',
      'Zoo Diner',
    ],
  ]);
  expect(places[0]?.lists).toEqual([1, 2]);
  expect(places[0]?.entries.map(({ list, note }) => [list, note])).toEqual([
    ['Want to go', null],
    ['Favorites', 'Good pie'],
  ]);
});

test('a list is crossed with a kind, and what is not known is counted and shown when asked for', async () => {
  const view = await start();
  expect(screen.getByText('7 places')).toBeTruthy();
  expect(screen.queryByText(/Kind not known: \d/)).toBeNull();
  await toggle('Want to go');
  await toggle('Restaurants');
  expect(titles()).toEqual(['Blue Pub', 'Zoo Diner']);
  expect(screen.getByText('2 places')).toBeTruthy();
  const counts = 'Only a suggestion: 1 · Kind not known: 1 · Outside Minnesota and Wisconsin: 1';
  expect(screen.getByText(counts)).toBeTruthy();
  await toggle('Kind not known: 1');
  await toggle('Only a suggestion: 1');
  expect(titles()).toEqual(['Blue Pub', 'Zoo Diner', 'maybe Diner', 'Nobody Knows']);

  // The counts stay when there are none.
  await toggle('Want to go');
  await toggle('Favorites');
  expect(
    screen.getByText(
      'Only a suggestion: 0 · Kind not known: 0 · Outside Minnesota and Wisconsin: 0',
    ),
  ).toBeTruthy();
  expect(titles()).toEqual(['Blue Pub']);

  // The choice is still there when the screen is opened again.
  await view.unmount();
  await start();
  expect(titles()).toEqual(['Blue Pub']);
  // So is what else was shown, as the map has the same.
  await toggle('Favorites');
  expect(titles()).toEqual(['Blue Pub', 'Zoo Diner', 'maybe Diner', 'Nobody Knows']);
  await toggle('Kind not known: 1');
  await toggle('Only a suggestion: 1');
  expect(titles()).toEqual(['Blue Pub', 'Zoo Diner']);
  await toggle('Restaurants');
  expect(screen.getByText('7 places')).toBeTruthy();
});

test('any or all is asked only when two are chosen', async () => {
  await start();
  await toggle('Restaurants');
  expect(screen.queryByRole('radio', { name: 'At least one of them' })).toBeNull();
  await toggle('Bars');
  expect(titles()).toEqual(['Blue Pub', 'Zoo Diner']);
  await pick('All of them at once');
  expect(titles()).toEqual(['Blue Pub']);
  await toggle('Restaurants');
  await toggle('Bars');
  await toggle('Places to hike');
  await toggle('Want to go');
  await toggle('Favorites');
  expect(titles()).toEqual(['Elm Trail', 'Oak Woods']);
  await pick('In all of them');
  expect(titles()).toEqual([]);
  await toggle('Places to hike');
  expect(titles()).toEqual(['Blue Pub']);
  await toggle('Want to go');
  await toggle('Favorites');
});

test('the nearest come first, and without a position the order is by name', async () => {
  jest.mocked(askPosition).mockResolvedValueOnce('switched off');
  await start();
  await pick('Nearest first');
  expect(screen.getByText(/^There is no position, so the order is by name/)).toBeTruthy();
  const byName = titles();
  expect(byName[0]).toBe('Blue Pub');
  jest.mocked(askPosition).mockResolvedValueOnce({ lat: 45, lon: -92, accuracy: 5 });
  await pick('Nearest first');
  expect(titles()).toEqual([
    ...['Zoo Diner', 'Oak Woods', 'Elm Trail', 'Blue Pub'],
    ...['Far Away', 'maybe Diner', 'Nobody Knows'],
  ]);
  // A tenth of a degree of latitude is 11.1 km.
  expect(screen.getByText('Restaurant · 11.1 km')).toBeTruthy();
  expect(screen.getByText('3 places without a known position: they come last.')).toBeTruthy();
  await pick('By name');
  expect(titles()).toEqual(byName);
});

test('a place opens with its lists, its note, where the kind is from, and its link', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  await start();
  await fireEvent.press(screen.getByText('Blue Pub'));
  expect(screen.getByText('In Want to go')).toBeTruthy();
  expect(screen.getByText('In Favorites\nGood pie')).toBeTruthy();
  expect(screen.getByText('Found as “Blue Pub” in the data of Overture Maps.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Open in Google Maps'));
  expect(open.mock.calls).toEqual([['https://www.google.com/maps/place/2']]);
});
