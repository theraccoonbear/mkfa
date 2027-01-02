import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Access, Receiver } from '../modules/recorder';
import { MapScreen } from '../src/land/MapScreen';
import padUs from '../../../server/test/land/recordings/pad-us.json';
import parcels from '../../../server/test/land/recordings/wi-parcels.json';

interface MapProps {
  children: React.ReactNode;
  onPress: (event: object) => void;
  onRegionWillChange: (event: object) => void;
  onRegionDidChange: (event: object) => void;
}
let mockMap: MapProps;
let mockShapes: GeoJSON.FeatureCollection;
let mockLayers: string[];
let mockStart: object | undefined;
const mockMoves: { center: [number, number]; zoom: number }[] = [];
const mockMove = (to: (typeof mockMoves)[number]) => void mockMoves.push(to);
jest.mock('@maplibre/maplibre-react-native', () => ({
  Camera: ({ ref, initialViewState }: { ref: { current: object }; initialViewState: object }) => {
    ref.current = { jumpTo: mockMove, easeTo: mockMove };
    mockStart = initialViewState;
    return null;
  },
  GeoJSONSource: (props: {
    id: string;
    data: GeoJSON.FeatureCollection;
    children: React.ReactNode;
  }) => {
    // The saved places have their own test.
    if (props.id === 'saved') return null;
    mockShapes = props.data;
    mockLayers = [];
    return props.children;
  },
  Layer: ({ id }: { id: string }) => {
    mockLayers.push(id);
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
let mockArea: string | null = null;
jest.mock('../src/land/area', () => ({
  area: { read: () => mockArea, write: (text: string) => (mockArea = text) },
}));
jest.mock('../src/setting', () => ({
  readSetting: () => undefined,
  writeSetting: () => undefined,
}));

const LAKE = { lat: 43.418, lon: -89.745 };
let access: Access;
const mockReceiver: jest.Mocked<Receiver> = {
  access: jest.fn(async () => access),
  requestLocation: jest.fn(async () => (access = { ...access, location: 'precise' })),
  position: jest.fn(async () => ({ ...LAKE, accuracy: 5 })),
};
jest.mock('../modules/recorder', () => ({
  get receiver() {
    return mockReceiver;
  },
}));

const fetcher = jest.spyOn(globalThis, 'fetch');
const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
const press = async (label: string) => {
  await fireEvent.press(screen.getByText(label));
  await wait();
};
const kinds = () => mockShapes.features.map(({ properties }) => properties?.['kind']);
/** What the services answered at the lake; the style of the map is not there. */
const online = async (input: unknown, init?: RequestInit) => {
  const form = String(init?.body);
  const all: { url: string; form: string; response: unknown }[] = [...padUs, ...parcels];
  const found = all.find(
    ({ url, form: asked }) =>
      url === String(input) &&
      (!url.endsWith('/query') ||
        (asked.includes(encodeURIComponent('-89.745')) &&
          asked.includes('returnGeometry=true') === form.includes('returnGeometry=true'))),
  );
  if (!found) throw new TypeError('Network request failed');
  return new Response(JSON.stringify(found.response));
};

const openRecord = jest.fn();
beforeEach(async () => {
  jest.clearAllMocks();
  mockMoves.length = 0;
  access = {
    location: 'none',
    canAskAgain: true,
    hasReceiver: true,
    locationOn: true,
    notifications: false,
  };
  await render(<MapScreen openRecord={openRecord} openRecordings={() => undefined} />);
  await fireEvent.layout(screen.getByTestId('place-map'), { width: 360, height: 380 });
});

test('nothing is asked for or sent before a press', async () => {
  await wait();
  expect(mockReceiver.access).not.toHaveBeenCalled();
  expect(mockReceiver.requestLocation).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  expect(kinds()).toEqual([]);
  expect(screen.getByText(/is sent from this phone to the map service of PAD-US/)).toBeTruthy();
});

test('"Where am I" shows the owner, whether the land is public, and the outline', async () => {
  fetcher.mockImplementation(online);
  await press('Where am I');
  expect(mockReceiver.requestLocation).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Position found, accurate to about 5 m.')).toBeTruthy();
  expect(
    screen.getByText('Public land, according to PAD-US and the county parcel data.'),
  ).toBeTruthy();
  expect(screen.getByText('Owner: WIS DEPT NATL RESOURCES')).toBeTruthy();
  expect(kinds()).toEqual(['parcel', 'accuracy', 'position', 'place']);
  // The marks lie on the parcel.
  expect(mockLayers.slice(0, 3)).toEqual(['parcel-fill', 'parcel-edge', 'parcel-line']);
  expect(mockMoves[0]).toEqual({
    center: [expect.closeTo(LAKE.lon, 5), expect.closeTo(LAKE.lat, 5)],
    zoom: 15,
  });
  // The phone keeps the area only.
  expect(JSON.parse(mockArea ?? '')).toEqual({ lat: 43.42, lon: -89.75, zoom: 13 });
  // Expo's fetch does not say by itself what it sends.
  for (const [, init] of fetcher.mock.calls) {
    expect(new Headers(init?.headers).get('content-type')).toMatch(/^application\/x-www-form-url/);
  }
});

test('a tap asks about that place, and says at once when there is no connection', async () => {
  fetcher.mockRejectedValue(new TypeError('Network request failed'));
  // Another metre, because answers are kept.
  await act(() => mockMap.onPress({ nativeEvent: { lngLat: [LAKE.lon, LAKE.lat + 0.00002] } }));
  await wait();
  expect(mockReceiver.access).not.toHaveBeenCalled();
  expect(screen.getByText('Place asked about: 43.41802, -89.74500')).toBeTruthy();
  expect(screen.getByText('No connection, so there is no answer for this place.')).toBeTruthy();
  expect(kinds()).toEqual(['place']);

  fetcher.mockImplementation(online);
  await press('Try again');
  expect(screen.getByText('Owner: WIS DEPT NATL RESOURCES')).toBeTruthy();
});

test('a service that refuses is not a lost connection', async () => {
  fetcher.mockImplementation(async () => new Response('', { status: 500 }));
  await act(() => mockMap.onPress({ nativeEvent: { lngLat: [LAKE.lon, LAKE.lat + 0.00004] } }));
  await wait();
  expect(screen.getByText('The lookup failed, so there is no answer for this place.')).toBeTruthy();
});

test('a map moved by hand stays where it is, also when the answer comes', async () => {
  let answer: () => void = () => undefined;
  const until = new Promise<void>((resolve) => (answer = resolve));
  fetcher.mockImplementation(async (...asked) => {
    await until;
    return online(...asked);
  });
  const view = { center: [LAKE.lon, LAKE.lat], zoom: 10, userInteraction: true };
  await act(() => mockMap.onRegionDidChange({ nativeEvent: view }));
  await act(() => mockMap.onPress({ nativeEvent: { lngLat: [LAKE.lon, LAKE.lat + 0.00006] } }));
  await act(() => mockMap.onRegionWillChange({ nativeEvent: view }));
  answer();
  await wait();
  expect(kinds()).toEqual(['parcel', 'place']);
  expect(mockMoves).toEqual([]);
});

test('the map begins at the last place', () => {
  // From the tests before: exact until the app ends.
  expect(mockStart).toEqual({ center: [LAKE.lon, LAKE.lat], zoom: 10 });
});

test.each<[Partial<Access>, RegExp]>([
  [{ hasReceiver: false }, /^This device has no satellite receiver/],
  [{ canAskAgain: false }, /^The app is not allowed your location/],
  [{ canAskAgain: false, location: 'approximate' }, /^Only your approximate location/],
  [{ location: 'precise', locationOn: false }, /^Location is switched off/],
])('without a position it says why: %j', async (change, message) => {
  access = { ...access, ...change };
  await press('Where am I');
  expect(screen.getByText(message)).toBeTruthy();
  expect(mockReceiver.position).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

test('no position in time and a failing receiver are said too', async () => {
  mockReceiver.position.mockResolvedValueOnce(null);
  await press('Where am I');
  expect(screen.getByText(/^No position was received/)).toBeTruthy();
  mockReceiver.position.mockRejectedValueOnce(new Error('at 43.418, -89.745'));
  await press('Where am I');
  expect(screen.getByText(/^The position is not available/)).toBeTruthy();
});

test('leads to the recorder', async () => {
  await press('Record');
  expect(openRecord).toHaveBeenCalledTimes(1);
});
