import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { MapScreen } from '../src/land/MapScreen';
import { KeptScreen } from '../src/kept/KeptScreen';
import type { KeptMap } from '../src/kept/types';

interface MapProps {
  children: React.ReactNode;
  onRegionDidChange: (event: object) => void;
}
let mockMap: MapProps;
const mockFit = jest.fn();
jest.mock('@maplibre/maplibre-react-native', () => ({
  Camera: ({ ref }: { ref?: { current: object } }) => {
    if (ref) ref.current = { fitBounds: mockFit };
    return null;
  },
  GeoJSONSource: () => null,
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
let mockMaps: readonly KeptMap[] = [];
let mockStopped = false;
const mockListeners = new Set<() => void>();
const mockKeep = jest.fn();
const mockRemove = jest.fn<Promise<void>, [string]>(async () => undefined);
jest.mock('../src/kept/kept', () => ({
  kept: {
    available: true,
    maps: () => mockMaps,
    subscribe: (listener: () => void) => {
      mockListeners.add(listener);
      return () => mockListeners.delete(listener);
    },
    keep: (...asked: unknown[]) => mockKeep(...asked),
    remove: (id: string) => mockRemove(id),
    stopped: () => mockStopped,
  },
}));

const TILES = 'https://tiles.example/week-1/{z}/{x}/{y}.pbf';
const style = {
  version: 8,
  sources: {
    map: { type: 'vector', url: 'https://tiles.example/planet' },
    relief: { type: 'raster', tileSize: 256, maxzoom: 6, tiles: ['https://tiles.example/r'] },
  },
  layers: [{ id: 'ground', type: 'background' }],
};
/** Every tile of zoom 14 has 100 kB. */
const online = async (url: unknown, init?: RequestInit) => {
  if (init?.method === 'HEAD') {
    return new Response(null, { headers: { 'content-length': '100000' } });
  }
  return Response.json(
    String(url).endsWith('/planet') ? { tiles: [TILES], minzoom: 0, maxzoom: 14 } : style,
  );
};
const fetcher = jest.spyOn(globalThis, 'fetch');
const heads = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'HEAD').length;

const map: KeptMap = {
  id: 'a',
  box: [-89.8, 43.38, -89.68, 43.46],
  keptAt: Date.UTC(2026, 11, 26, 18),
  style: { version: 8, sources: {}, layers: [] },
  state: 'kept',
  share: 1,
  bytes: 1_100_000,
  letters: 6_900_000,
};
const change = (maps: readonly KeptMap[]) =>
  act(() => {
    mockMaps = maps;
    mockListeners.forEach((listener) => listener());
  });
const look = (zoom: number, lat = 43.418) =>
  act(() =>
    mockMap.onRegionDidChange({
      nativeEvent: { center: [-89.745, lat], zoom, bounds: [-90, 43, -89, 44] },
    }),
  );
const tick = (seconds: number) => act(() => jest.advanceTimersByTimeAsync(seconds * 1000));
const TOO_LARGE = 'This area is too large to keep. Zoom in on the map.';

beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockMaps = [];
  mockStopped = false;
  fetcher.mockRejectedValue(new TypeError('Network request failed'));
});
afterEach(() => jest.useRealTimers());

const open = async () => {
  await render(<KeptScreen back={() => undefined} />);
  await fireEvent.layout(screen.getByTestId('kept-map'), { width: 360, height: 300 });
};

test('without a connection it says so, and asks again when told to', async () => {
  await open();
  await look(13);
  await tick(1);
  expect(screen.getByText('No answer from the map server. Is there a connection?')).toBeTruthy();
  expect(screen.queryByText('Keep this map')).toBeNull();
  fetcher.mockImplementation(online);
  await fireEvent.press(screen.getByText('Try again'));
  await tick(1);
  expect(screen.getByText(/in full detail: about \d+ MB$/)).toBeTruthy();
});

test('an area that is too large is refused without a request', async () => {
  fetcher.mockImplementation(online);
  await open();
  await look(7);
  await tick(5);
  expect(screen.getByText(TOO_LARGE)).toBeTruthy();
  expect(screen.queryByText('Keep this map')).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

test('one with too many bytes is refused too', async () => {
  fetcher.mockImplementation(online);
  await open();
  // Some 600 tiles of 100 kB.
  await look(8.8, 43.9);
  await tick(1);
  expect(heads()).toBe(16);
  expect(screen.getByText(TOO_LARGE)).toBeTruthy();
});

test('the size is asked for once the map is still, and what is kept has the tiles named', async () => {
  fetcher.mockImplementation(online);
  await open();
  await look(13, 43.1);
  await tick(0.5);
  await look(13, 43.2);
  await tick(0.5);
  expect(heads()).toBe(0);
  expect(screen.getByText(/in full detail: size…$/)).toBeTruthy();
  await tick(0.5);
  // As many as there are.
  expect(heads()).toBeGreaterThan(0);
  expect(heads()).toBeLessThanOrEqual(16);

  mockKeep.mockResolvedValue('no space');
  await fireEvent.press(screen.getByText('Keep this map'));
  const [box, pinned] = mockKeep.mock.calls[0];
  expect(box[1]).toBeLessThan(43.2);
  expect(box[3]).toBeGreaterThan(43.2);
  expect(pinned.sources.map).toEqual({ type: 'vector', tiles: [TILES], minzoom: 0, maxzoom: 14 });
  expect(pinned.sources.relief).toEqual(style.sources.relief);
  expect(screen.getByText('There is not enough free space on this phone.')).toBeTruthy();
});

test('a download shows how far it is and why it waits, and can be cancelled', async () => {
  await open();
  await change([{ ...map, state: 'loading', share: 0.456 }]);
  expect(screen.getByText('Loading the map: 45%')).toBeTruthy();
  await change([{ ...map, state: 'loading', share: 0.456, problem: 'connection' }]);
  expect(
    screen.getByText(/No connection\. It goes on by itself when there is one\.$/),
  ).toBeTruthy();
  await change([{ ...map, state: 'loading', share: 0.456, problem: 'space' }]);
  expect(screen.getByText(/The phone is full\./)).toBeTruthy();
  await fireEvent.press(screen.getByText('Cancel'));
  expect(mockRemove).toHaveBeenCalledWith('a');
});

test('one that became too large says so', async () => {
  mockStopped = true;
  await open();
  expect(screen.getByText(/^The map was larger than the 50 MB allowed/)).toBeTruthy();
});

test('lists what is kept with its real size, shows it, and asks before deleting', async () => {
  mockMaps = [map, { ...map, id: 'b', state: 'broken', bytes: 400_000 }];
  await open();
  expect(screen.getByText('9.7 km × 8.9 km, 1.1 MB')).toBeTruthy();
  expect(screen.getByText('Not complete. Delete it and keep it again.')).toBeTruthy();
  expect(
    screen.getByText(
      'Together 8.4 MB on this phone, with 6.9 MB of letters and icons for all of them.',
    ),
  ).toBeTruthy();
  await fireEvent.press(screen.getByText('9.7 km × 8.9 km, 1.1 MB'));
  expect(mockFit.mock.calls[0][0]).toEqual(map.box);

  const [first] = screen.getAllByLabelText('Delete this map');
  if (first) await fireEvent.press(first);
  expect(mockRemove).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Keep'));
  expect(screen.getAllByLabelText('Delete this map')).toHaveLength(2);
  const [again] = screen.getAllByLabelText('Delete this map');
  if (again) await fireEvent.press(again);
  await fireEvent.press(screen.getByText('Delete'));
  expect(mockRemove).toHaveBeenCalledWith('a');
});

test('the first screen leads to it, and says how far a download is', async () => {
  const openKept = jest.fn();
  await render(<MapScreen openRecordings={() => undefined} openKept={openKept} />);
  await fireEvent.press(screen.getByText('Offline maps'));
  expect(openKept).toHaveBeenCalledTimes(1);
  await change([{ ...map, state: 'loading', share: 0.5 }]);
  expect(screen.getByText('Offline maps: 50%')).toBeTruthy();
  await render(<MapScreen openRecordings={() => undefined} />);
  expect(screen.queryByText(/^Offline maps/)).toBeNull();
});
