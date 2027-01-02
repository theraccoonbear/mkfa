import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { MapScreen } from '../src/land/MapScreen';
import { boxOf } from '../src/land/parcelView';
import { CrossScreen } from '../src/places/CrossScreen';
import { select } from '../src/places/selection';
import type { Fact, SavedPlaces, StoredPlace } from '../src/places/store';

interface Event {
  readonly nativeEvent: object;
  stopPropagation?: () => void;
}
interface MapProps {
  children: React.ReactNode;
  onPress: (event: Event) => void;
  onRegionDidChange: (event: Event) => void;
}
interface SourceProps {
  id: string;
  data: GeoJSON.FeatureCollection;
  children: React.ReactNode;
  cluster?: boolean;
  onPress?: (event: Event) => void;
  ref?: { current: unknown };
}
let mockMap: MapProps;
let mockSaved: SourceProps;
const mockBelow = new Map<string, string | undefined>();
const mockMove = jest.fn();
jest.mock('@maplibre/maplibre-react-native', () => ({
  Camera: ({ ref }: { ref: { current: unknown } }) => {
    ref.current = { jumpTo: mockMove, easeTo: mockMove };
    return null;
  },
  GeoJSONSource: (props: SourceProps) => {
    if (props.id === 'saved') mockSaved = props;
    if (props.ref) props.ref.current = { getClusterExpansionZoom: async () => 11 };
    return props.children;
  },
  Layer: ({ id, beforeId }: { id: string; beforeId?: string }) => {
    mockBelow.set(id, beforeId);
    return null;
  },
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
let mockArea: string | null = JSON.stringify({ lat: 45, lon: -92, zoom: 9 });
jest.mock('../src/land/area', () => ({
  area: { read: () => mockArea, write: (text: string) => void (mockArea = text) },
}));
jest.mock('../src/setting', () => ({
  readSetting: () => undefined,
  writeSetting: () => undefined,
}));
jest.mock('../modules/recorder', () => ({ receiver: undefined }));

const fetcher = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));

// Everything here is made up.
const fact = (source: string, kinds: string[] | null, lat?: number): Fact => ({
  ...{ source, kinds, address: null, lat: lat ?? null, lon: lat === undefined ? null : -92 },
});
const place = (id: number, title: string, facts: Fact[], note: string | null = null) =>
  ({
    ...{ id, title, note, facts, tags: [], comment: null, text: null, candidates: [] },
    ...{
      lookup: 'none',
      url: `https://www.google.com/maps/place/${id}`,
      corrections: {},
      offered: [],
    },
  }) satisfies StoredPlace;
const PLACES = [
  place(1, 'Zoo Diner', [fact('map', ['cafe'], 45.1)], 'Good pie'),
  place(2, 'Blue Pub', [fact('map', ['bar'], 45.2)]),
  place(3, 'Far Cafe', [fact('map', ['cafe'], 48)]),
  place(4, 'Somewhere Cafe', [fact('name', ['cafe'])]),
];
const store = {
  lists: async () => ({
    lists: [
      {
        ...{ id: 1, name: 'Want to go', description: null, exportedAt: null },
        ...{ origin: 'export' as const, places: PLACES.length },
      },
    ],
    damagedFiles: 0,
  }),
  places: async () => PLACES,
} as Partial<SavedPlaces> as SavedPlaces;

const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
const openList = jest.fn();
const openMap = jest.fn();
const showMap = async () => {
  await render(
    <MapScreen
      openRecordings={() => undefined}
      openPlaces={() => undefined}
      openChoice={openList}
      places={store}
    />,
  );
  await wait();
};
const showList = async () => {
  await render(
    <CrossScreen store={store} back={() => undefined} openMap={openMap} locate={() => undefined} />,
  );
  await wait();
};
/** The map stops with this area on the screen. */
const see = (bounds: number[]) =>
  act(() =>
    mockMap.onRegionDidChange({
      nativeEvent: { center: [-92, 45], zoom: 9, bounds, userInteraction: true },
    }),
  );
/** As on Android: from the source it goes on to the map, unless that is stopped. */
const tapSymbol = async (lat: number, features: object[]) => {
  let stopped = false;
  const event = {
    nativeEvent: { lngLat: [-92, lat], point: [100, 50], features },
    stopPropagation: () => void (stopped = true),
  };
  await act(() => {
    mockSaved.onPress?.(event);
    if (!stopped) mockMap.onPress(event);
  });
  await wait();
};
const symbol = (lat: number, properties: object) => ({
  type: 'Feature',
  properties,
  geometry: { type: 'Point', coordinates: [-92, lat] },
});
const drawn = () =>
  mockSaved.data.features.map(({ properties, geometry }) => [
    properties,
    geometry.type === 'Point' && geometry.coordinates,
  ]);

beforeEach(() => {
  jest.clearAllMocks();
  select({
    choice: { lists: new Set(), listMode: 'any', kinds: new Set(), kindMode: 'any' },
    ...{ shown: new Set(), onlyArea: false, onMap: false },
  });
});

test('the result of the list is put on the map, and says what is not on it', async () => {
  await showList();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Cafés' }));
  expect(screen.getByText('3 places')).toBeTruthy();
  await fireEvent.press(screen.getByText('Show on the map'));
  expect(openMap).toHaveBeenCalledTimes(1);
  await screen.unmount();

  await showMap();
  expect(mockSaved.cluster).toBe(true);
  expect(drawn()).toEqual([
    [{ place: 3 }, [-92, 48]],
    [{ place: 1 }, [-92, 45.1]],
  ]);
  expect(screen.getByText('1 not shown: position not known')).toBeTruthy();
  await see([-93, 44, -91, 46]);
  expect(screen.getByText('1 saved place here')).toBeTruthy();
  await see([-93, 40, -91, 41]);
  expect(screen.getByText('None of 2 saved places here')).toBeTruthy();
  // Nothing is known here of the size of the map, so it stays.
  await fireEvent.press(screen.getByText('Show all'));
  expect(mockMove).not.toHaveBeenCalled();
  await fireEvent(screen.getByTestId('place-map'), 'layout', {
    nativeEvent: { layout: { width: 360, height: 333 } },
  });
  await see([-93, 40, -91, 41]);
  await fireEvent.press(screen.getByText('Show all'));
  const [{ center, zoom }] = mockMove.mock.calls[0] as [{ center: number[]; zoom: number }];
  const [lon = 0, lat = 0] = center;
  // Both, at 45.1 and 48 degrees, are below the bar, which covers 144 points.
  const below = boxOf({ lat, lon, zoom }, { width: 360, height: 333 - 2 * 144 });
  expect(below[3]).toBeGreaterThan(48);
  expect(boxOf({ lat, lon, zoom }, { width: 360, height: 333 })[1]).toBeLessThan(45.1);
  // And they are as far apart as they can be: more than 150 of the 189 points below it.
  const [, south, , north] = boxOf({ lat, lon, zoom }, { width: 360, height: 150 });
  expect(north - south).toBeLessThan(48 - 45.1);
  // Lower than what covers it: still a view.
  await fireEvent(screen.getByTestId('place-map'), 'layout', {
    nativeEvent: { layout: { width: 360, height: 120 } },
  });
  await see([-93, 40, -91, 41]);
  await fireEvent.press(screen.getByText('Show all'));
  const last = mockMove.mock.lastCall?.[0] as { center: number[]; zoom: number };
  expect([...last.center, last.zoom].every(Number.isFinite)).toBe(true);
  await fireEvent.press(screen.getByText('List'));
  expect(openList).toHaveBeenCalledTimes(1);
  expect(fetcher).not.toHaveBeenCalled();
});

test('they are hidden with one tap, and are not there before they are asked for', async () => {
  await showMap();
  expect(drawn()).toEqual([]);
  expect(screen.queryByText('Hide')).toBeNull();
  await act(() => select({ onMap: true }));
  await wait();
  expect(drawn()).toHaveLength(3);
  await tapSymbol(45.1, [symbol(45.1, { place: 1 })]);
  await fireEvent.press(screen.getByText('Hide'));
  expect(drawn()).toEqual([]);
  expect(screen.queryByText('Zoo Diner')).toBeNull();
  expect(screen.getByText('Who owns this land?')).toBeTruthy();
});

test('a tap on a symbol opens the place, and the land is asked about only after that', async () => {
  select({ onMap: true });
  await showMap();
  await tapSymbol(45.1001, [symbol(45.1, { place: 1 })]);
  expect(screen.getByText('Zoo Diner')).toBeTruthy();
  expect(screen.getByText('Café')).toBeTruthy();
  expect(screen.getByText('In Want to go\nGood pie')).toBeTruthy();
  expect(screen.queryByText(/^Place asked about/)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Whose land is this?'));
  await wait();
  expect(fetcher).toHaveBeenCalled();
  expect(screen.getByText('Place asked about: 45.10000, -92.00000')).toBeTruthy();
  expect(screen.queryByText('Zoo Diner')).toBeNull();
});

test('places under one finger open together, the nearest first', async () => {
  select({ onMap: true });
  await showMap();
  await tapSymbol(45.19, [symbol(45.1, { place: 1 }), symbol(45.2, { place: 2 })]);
  const names = screen.getAllByText(/^(Zoo Diner|Blue Pub)$/).map(({ props }) => props.children);
  expect(names).toEqual(['Blue Pub', 'Zoo Diner']);
});

test('a tap on a group moves the map closer, and asks nothing', async () => {
  select({ onMap: true });
  await showMap();
  await tapSymbol(45.15, [symbol(45.15, { cluster: true, cluster_id: 7, point_count: 2 })]);
  expect(mockMove).toHaveBeenLastCalledWith({ center: [-92, 45.15], zoom: 11 });
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByText('Who owns this land?')).toBeTruthy();
});

test('the list can have only what is in the area of the map', async () => {
  await showMap();
  await see([-93, 44, -91, 46]);
  await screen.unmount();
  await showList();
  expect(screen.getByText('4 places')).toBeTruthy();
  const only = { name: 'Only in the area that the map shows' };
  await fireEvent.press(screen.getByRole('checkbox', only));
  expect(screen.getByText('2 places in the area of the map')).toBeTruthy();
  expect(screen.getByText('1 place without a known position: it is left out.')).toBeTruthy();
  expect(screen.queryByText('Far Cafe')).toBeNull();
  await fireEvent.press(screen.getByText('Show on the map'));
  await screen.unmount();
  await showMap();
  await see([-93, 44, -91, 46]);
  expect(screen.getByText('2 saved places here')).toBeTruthy();
});

test('their layers lie below the position and the place asked about', async () => {
  await showMap();
  const chain = ['saved-edge'];
  for (let next = mockBelow.get('saved-edge'); next; next = mockBelow.get(next)) chain.push(next);
  expect(chain).toEqual([
    ...['saved-edge', 'saved-disc', 'saved-middle', 'saved-group', 'accuracy'],
  ]);
});

test('the area of a view is that of Web Mercator', () => {
  // At zoom 0 the world has 512 points; its edge is at 85.0511 degrees (EPSG:3857).
  const world = boxOf({ lat: 0, lon: 0, zoom: 0 }, { width: 512, height: 512 });
  [-180, -85.0511, 180, 85.0511].forEach((edge, i) => expect(world[i]).toBeCloseTo(edge, 4));
  // At zoom 1 it is twice as large: this is its north-western quarter.
  const quarter = boxOf({ lat: 66.51326, lon: -90, zoom: 1 }, { width: 512, height: 512 });
  [-180, 0, 0, 85.0511].forEach((edge, i) => expect(quarter[i]).toBeCloseTo(edge, 3));
});
