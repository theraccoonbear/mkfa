import { applyCorrections, type Corrections, type FoundPlace } from '@mkfa/core/saved-places';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { MapScreen } from '../src/land/MapScreen';
import { startPlacing, type Placing } from '../src/places/corrections';
import { CrossScreen } from '../src/places/CrossScreen';
import { PlaceListScreen } from '../src/places/PlaceListScreen';
import { select } from '../src/places/selection';
import type { Fact, SavedPlaces, StoredPlace } from '../src/places/store';

interface MapProps {
  children: React.ReactNode;
  onPress: (event: object) => void;
  onLongPress: (event: object) => void;
}
let mockMap: MapProps;
jest.mock('@maplibre/maplibre-react-native', () => ({
  Camera: () => null,
  GeoJSONSource: ({ children }: { children: React.ReactNode }) => children,
  Layer: () => null,
  LogManager: { onLog: () => undefined },
  Map: (props: MapProps) => {
    mockMap = props;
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
const mockPosition = jest.fn();
jest.mock('../src/land/position', () => ({
  ASKING: 'Asking',
  askPosition: () => mockPosition() as unknown,
}));
jest.mock('../modules/recorder', () => ({ receiver: undefined }));

const fetcher = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));

// Everything here is made up.
const found = (name: string, kind: string, lat: number): FoundPlace => ({
  ...{ name, kinds: [kind], lat, lon: -92, source: 'X' },
});
const CAFE = found('Oak Cafe', 'cafe', 45);
const BAR = found('Oak Bar', 'bar', 46);
interface Stored {
  id: number;
  title: string;
  lookup: string;
  candidates: FoundPlace[];
  facts: Fact[];
}
const SHARED: Stored = {
  ...{ id: 1, title: 'Oak', lookup: 'position unknown', candidates: [CAFE, BAR], facts: [] },
};
const UNKNOWN: Stored[] = [2, 3].map((id) => ({
  ...{ id, title: `Nobody knows ${id}`, lookup: 'none', candidates: [], facts: [] },
}));
let said: Map<number, Corrections>;
const store = {
  lists: async () => ({
    lists: [
      {
        ...{ id: 1, name: 'Trips', description: null, exportedAt: null },
        ...{ origin: 'export' as const, places: 3 },
      },
    ],
    damagedFiles: 0,
  }),
  places: async () =>
    [SHARED, ...UNKNOWN].map((one): StoredPlace => {
      const corrections = said.get(one.id) ?? {};
      return {
        ...{ ...one, note: null, url: null, tags: [], comment: null, text: null },
        ...{ corrections, offered: one.candidates, ...applyCorrections(one, corrections) },
      };
    }),
  setCorrections: jest.fn(async (corrections) => {
    for (const { place, field, value } of corrections) {
      const all = Object.entries({ ...said.get(place), [field]: value });
      said.set(place, Object.fromEntries(all.filter(([, one]) => one !== undefined)));
    }
  }),
} as Partial<SavedPlaces> as jest.Mocked<SavedPlaces>;

const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
const press = async (label: string) => {
  await fireEvent.press(screen.getByText(label));
  await wait();
};
const open = async (title: string) => {
  await fireEvent.press(screen.getByLabelText(`Correct: ${title}`));
  await wait();
};
const check = async (name: string) => {
  await fireEvent.press(screen.getByRole('checkbox', { name }));
  await wait();
};
/** The list and the map, one at a time, as in the app. */
function Screens() {
  const [onMap, setOnMap] = useState(false);
  const locate = (placing: Omit<Placing, 'back'>) => {
    startPlacing({ ...placing, back: () => setOnMap(false) });
    setOnMap(true);
  };
  return onMap ? (
    <MapScreen openRecordings={() => undefined} places={store} />
  ) : (
    <PlaceListScreen store={store} id={1} locate={locate} back={() => undefined} />
  );
}
const touch = async (how: 'onPress' | 'onLongPress', lat: number, lon: number) => {
  await act(() => mockMap[how]({ nativeEvent: { lngLat: [lon, lat], point: [100, 50] } }));
  await wait();
};

beforeEach(() => {
  jest.clearAllMocks();
  said = new Map();
});

test('a suggestion is confirmed with one tap, and that is undone with another', async () => {
  await render(<Screens />);
  await wait();
  expect(
    screen.getByText(/because its position is not. Perhaps it is “Oak Cafe” \(Café\)/),
  ).toBeTruthy();
  expect(screen.getByText('It could also be 1 other place: see “Correct”.')).toBeTruthy();
  await press('Yes, it is “Oak Cafe”');
  expect(said.get(1)).toEqual({ match: CAFE });
  expect(screen.getByText('Oak: confirmed as “Oak Cafe”.')).toBeTruthy();
  expect(screen.getByText('You confirmed that it is “Oak Cafe” in the data of X.')).toBeTruthy();
  expect(screen.getByText('Café')).toBeTruthy();
  expect(screen.queryByText('Yes, it is “Oak Cafe”')).toBeNull();
  await press('Undo the correction');
  expect(said.get(1)).toEqual({});
  expect(screen.getByText('Yes, it is “Oak Cafe”')).toBeTruthy();
});

test('another one is chosen, or none, and each is taken back', async () => {
  await render(<Screens />);
  await wait();
  await open('Oak');
  await fireEvent.press(screen.getByRole('radio', { name: 'Oak Bar · Bar' }));
  await wait();
  expect(said.get(1)).toEqual({ match: BAR });
  await open('Oak');
  await fireEvent.press(screen.getByRole('radio', { name: 'None of these' }));
  await wait();
  expect(said.get(1)).toEqual({ match: null });
  expect(
    screen.getByText('You said that it is none of the places found. Kind not known.'),
  ).toBeTruthy();
  // What was found can still be chosen.
  await open('Oak');
  expect(screen.getByRole('radio', { name: 'Oak Cafe · Café' })).toBeTruthy();
  await press('Take back which place it is');
  expect(said.get(1)).toEqual({});
  // Undo brings back what was said before, and not what was found.
  await press('Undo the correction');
  expect(said.get(1)).toEqual({ match: null });
});

test('the kind is set by hand', async () => {
  await render(<Screens />);
  await wait();
  await open('Nobody knows 2');
  await press('Save the kind');
  expect(screen.getByText('Choose at least one kind.')).toBeTruthy();
  await check('Water');
  await check('Park');
  await press('Save the kind');
  expect(said.get(2)).toEqual({ kinds: ['park', 'water'] });
  expect(screen.getByText('Park, Water')).toBeTruthy();
  expect(screen.getByText('The kind is the one you chose.')).toBeTruthy();
});

test('the position is set on the map, and nothing is asked of anybody', async () => {
  await render(<Screens />);
  await wait();
  await open('Nobody knows 2');
  await press('Set it on the map');
  expect(screen.getByText('Where is “Nobody knows 2”?')).toBeTruthy();
  expect(screen.queryByText('It is here')).toBeNull();
  await touch('onPress', 43.4, -89.7);
  await touch('onLongPress', 43.5, -89.8);
  mockPosition.mockResolvedValueOnce({ lat: 43.6, lon: -89.9, accuracy: 5 });
  await press('Where am I');
  await touch('onPress', 43.418, -89.745);
  await press('It is here');
  expect(said.get(2)).toEqual({ position: { lat: 43.418, lon: -89.745 } });
  expect(screen.getByText('Nobody knows 2: position set.')).toBeTruthy();
  expect(screen.getByText(/You set the position\.$/)).toBeTruthy();

  // Cancelled, it stays where it is.
  await open('Nobody knows 2');
  expect(screen.getByText('43.41800, -89.74500')).toBeTruthy();
  await press('Move it on the map');
  await touch('onPress', 1, 2);
  await press('Cancel');
  expect(said.get(2)).toEqual({ position: { lat: 43.418, lon: -89.745 } });
  const asked = fetcher.mock.calls.map(([url]) => String(url));
  expect(asked.filter((url) => !url.includes('openfreemap'))).toEqual([]);
});

test('a place of the data is looked at on the map before it is confirmed', async () => {
  await render(<Screens />);
  await wait();
  await open('Oak');
  await press('See number 2 on the map');
  expect(screen.getByText('Is this “Oak”?')).toBeTruthy();
  await press('Yes, this is it');
  expect(said.get(1)).toEqual({ match: BAR });
});

test('the kind of several places is set at once, and undone at once', async () => {
  select({ shown: new Set(['unknown']) });
  await render(
    <CrossScreen
      store={store}
      back={() => undefined}
      openMap={() => undefined}
      locate={() => undefined}
    />,
  );
  await wait();
  await check('Places to hike');
  await press('Set the kind of several');
  await press('Choose all');
  expect(screen.getByText('3 places chosen')).toBeTruthy();
  await check('Oak');
  await press('Set the kind');
  await check('Place to hike');
  await press('Save the kind');
  expect(store.setCorrections).toHaveBeenCalledTimes(1);
  expect([said.get(1), said.get(2), said.get(3)]).toEqual([
    ...[undefined, { kinds: ['hike'] }, { kinds: ['hike'] }],
  ]);
  expect(screen.getByText('2 places')).toBeTruthy();
  await press('Undo the correction');
  expect([said.get(2), said.get(3)]).toEqual([{}, {}]);
});

test('what cannot be stored is said, without what it was', async () => {
  const log = jest.spyOn(console, 'error');
  await render(<Screens />);
  await wait();
  store.setCorrections.mockRejectedValueOnce(new Error('secret'));
  await press('Yes, it is “Oak Cafe”');
  expect(screen.getByText('That did not work. Is the storage full?')).toBeTruthy();
  expect(log).not.toHaveBeenCalled();
});
