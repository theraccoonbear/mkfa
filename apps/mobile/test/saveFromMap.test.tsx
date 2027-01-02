import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { MapScreen } from '../src/land/MapScreen';
import type { SavedPlaces, Spot, StoredList } from '../src/places/store';

interface MapProps {
  ref?: { current: unknown };
  children: React.ReactNode;
  onPress: (event: object) => void;
  onLongPress: (event: object) => void;
}
let mockMap: MapProps;
let mockDrawn: object[];
const mockQuery = jest.fn<Promise<object[]>, [unknown]>(async () => mockDrawn);
jest.mock('@maplibre/maplibre-react-native', () => ({
  Camera: () => null,
  GeoJSONSource: ({ children }: { children: React.ReactNode }) => children,
  Layer: () => null,
  LogManager: { onLog: () => undefined },
  Map: (props: MapProps) => {
    mockMap = props;
    if (props.ref) props.ref.current = { queryRenderedFeatures: mockQuery };
    return props.children;
  },
  NetworkManager: { setConnected: () => undefined },
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../src/land/area', () => ({ area: { read: () => null, write: () => undefined } }));
jest.mock('../src/setting', () => ({
  readSetting: () => undefined,
  writeSetting: () => undefined,
}));
jest.mock('../modules/recorder', () => ({ receiver: undefined }));

const fetcher = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));

// Made-up places around a public landmark.
const LAKE = { lat: 43.418, lon: -89.745 };
const CAFE = {
  properties: { name: 'Example Cafe', class: 'cafe', subclass: 'cafe' },
  geometry: { type: 'Point', coordinates: [-89.7451, 43.4181] },
};
let lists: StoredList[];
let members: Map<number, Set<number>>;
let saved: { id: number; spot: Spot }[];
const store = {
  lists: async () => ({ lists, damagedFiles: 0 }),
  make: async (name) => {
    const id = lists.length + 1;
    lists = [
      ...lists,
      { id, name, description: null, exportedAt: null, origin: 'mkfa', places: 0 },
    ];
    return id;
  },
  savedAt: async ({ name }) => saved.find(({ spot }) => spot.name === name)?.id ?? null,
  listsWith: async (place) => [...(members.get(place) ?? [])],
  save: async (list, id, spot) => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    const place = id ?? saved.length + 1;
    if (id === null) saved.push({ id: place, spot });
    members.set(place, new Set([...(members.get(place) ?? []), list]));
    return place;
  },
  correct: async (id, spot) => {
    saved = saved.map((one) => (one.id === id ? { id, spot } : one));
  },
  takeOut: async (list, place) => void members.get(place)?.delete(list),
  putBack: async (list, place) => void members.get(place)?.add(list),
} as Partial<SavedPlaces> as SavedPlaces;

const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await wait();
};
const touch = async (how: 'onPress' | 'onLongPress') => {
  await act(() =>
    mockMap[how]({ nativeEvent: { lngLat: [LAKE.lon, LAKE.lat], point: [100, 50] } }),
  );
  await wait();
};
const checked = (label: string) =>
  screen.getByLabelText(label).props['accessibilityState']?.checked as boolean;
const show = async () => {
  await render(<MapScreen openRecordings={() => undefined} places={store} />);
  await wait();
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockDrawn = [CAFE];
  lists = [];
  saved = [];
  members = new Map();
  await store.make('Hikes');
  await store.make('Food');
  await show();
});

test('a tap on a named place and one on a list save it, and nothing is asked of anybody', async () => {
  await touch('onPress');
  expect(mockQuery).toHaveBeenCalledWith([
    [84, 34],
    [116, 66],
  ]);
  expect(screen.getByText('Example Cafe')).toBeTruthy();
  expect(screen.getByText('Café · 43.41810, -89.74510')).toBeTruthy();
  await press('Food');
  expect(saved).toEqual([
    {
      id: 1,
      spot: {
        source: 'map',
        name: 'Example Cafe',
        kinds: ['cafe'],
        position: { lat: 43.4181, lon: -89.7451 },
      },
    },
  ]);
  expect(screen.getByText('Saved to “Food”.')).toBeTruthy();
  expect([checked('Food'), checked('Hikes')]).toEqual([true, false]);
  expect(fetcher).not.toHaveBeenCalled();
});

test('a place that is saved already says so, is taken out again, and that is undone', async () => {
  await touch('onPress');
  // Without waiting for the slow store between them: both have to be the same place.
  await fireEvent.press(screen.getByLabelText('Food'));
  await fireEvent.press(screen.getByLabelText('Hikes'));
  await wait();
  expect(saved).toHaveLength(1);
  await screen.unmount();
  await show();
  await touch('onPress');
  expect([checked('Food'), checked('Hikes')]).toEqual([true, true]);
  await press('Food');
  expect(screen.getByText('Taken out of “Food”.')).toBeTruthy();
  expect(checked('Food')).toBe(false);
  await fireEvent.press(screen.getByText('Undo'));
  await wait();
  expect(checked('Food')).toBe(true);
  expect(screen.queryByText('Undo')).toBeNull();
});

test('a held point is saved with its position, and its name and kind also after that', async () => {
  await touch('onLongPress');
  expect(mockQuery).not.toHaveBeenCalled();
  await press('Hikes');
  expect(saved[0]?.spot).toEqual({ source: 'user', kinds: [], position: LAKE });
  const field = screen.getByLabelText('Name of the place');
  await fireEvent.changeText(field, 'Example Spring');
  await fireEvent(field, 'endEditing');
  await press('Water');
  expect(saved).toHaveLength(1);
  expect(saved[0]?.spot).toMatchObject({ name: 'Example Spring', kinds: ['water'] });
  expect(fetcher).not.toHaveBeenCalled();
});

test('a new list is made on the way, and has the place', async () => {
  await touch('onPress');
  await press('New list');
  await fireEvent.changeText(screen.getByLabelText('Name of the list'), 'Later');
  await fireEvent.press(screen.getByText('Make list'));
  await wait();
  expect(checked('Later')).toBe(true);
  expect(screen.queryByLabelText('Name of the list')).toBeNull();
});

test('beside a named place, or after a press, the land is asked about as before', async () => {
  mockDrawn = [{ ...CAFE, properties: { name: 'Example Road', class: 'minor' } }];
  await touch('onPress');
  expect(fetcher).toHaveBeenCalled();
  expect(screen.getByText('Place asked about: 43.41800, -89.74500')).toBeTruthy();
  // The same can be saved without holding a finger still.
  await fireEvent.press(screen.getByText('Save this place'));
  await wait();
  expect(screen.getByText('Save this point')).toBeTruthy();
  fetcher.mockClear();
  mockDrawn = [CAFE];
  await touch('onPress');
  expect(fetcher).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Whose land is this?'));
  await wait();
  expect(fetcher).toHaveBeenCalled();
  expect(screen.getByText('Place asked about: 43.41810, -89.74510')).toBeTruthy();
});

test('a map that gives no answer does not take the land lookup away', async () => {
  mockQuery.mockRejectedValueOnce(new Error('no map'));
  await touch('onPress');
  expect(screen.getByText('Place asked about: 43.41800, -89.74500')).toBeTruthy();
});

test('what cannot be stored is said, without what it was', async () => {
  await touch('onPress');
  const save = jest.spyOn(store, 'save').mockRejectedValueOnce(new Error('Example Cafe'));
  await press('Food');
  save.mockRestore();
  expect(screen.getByText('That did not work. Is the storage full?')).toBeTruthy();
  expect(checked('Food')).toBe(false);
});
