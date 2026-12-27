import { act, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { bounds, toLineString } from '../src/geo';
import type { KeptMap } from '../src/kept/types';
import { MAP_STYLE_URL } from '../src/mapStyle';
import { TrackMap } from '../src/RouteMap';
import { RouteScreen } from '../src/RouteScreen';
import { syntheticRoute } from '../src/syntheticRoute';

interface MapProps {
  mapStyle: string;
  onDidFinishLoadingStyle: () => void;
  onDidFailLoadingMap: () => void;
  onDidFinishLoadingMap: () => void;
  onRegionDidChange: (event: object) => void;
  children?: unknown;
}
let mockMap: MapProps;
let mockMaps = 0;
let mockLine: unknown;
let mockLog: (event: { message: string }) => boolean;
const mockConnected = jest.fn();
jest.mock('@maplibre/maplibre-react-native', () => ({
  Camera: () => null,
  GeoJSONSource: ({ data }: { data: unknown }) => {
    mockLine = data;
    return null;
  },
  Layer: () => null,
  LogManager: { onLog: (handler: typeof mockLog) => (mockLog = handler) },
  Map: (props: MapProps) => {
    mockMap = props;
    mockUseEffect(() => void mockMaps++, []);
    return props.children;
  },
  NetworkManager: { setConnected: (connected: boolean) => mockConnected(connected) },
}));
const mockUseEffect = useEffect;
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

let mockKept: KeptMap[] = [];
const mockKeptChanged = new Set<() => void>();
jest.mock('../src/kept/kept', () => ({
  kept: {
    maps: () => mockKept,
    subscribe: (listener: () => void) => {
      mockKeptChanged.add(listener);
      return () => mockKeptChanged.delete(listener);
    },
  },
}));

const remote = {
  version: 8,
  sources: { tiles: { type: 'vector', url: 'https://tiles.example/tiles.json' } },
  layers: [
    { id: 'ground', type: 'background' },
    { id: 'water', type: 'fill', source: 'tiles', 'source-layer': 'water' },
  ],
};
const MISSING = 'The map is not available.';
const GAPS = 'Parts of the map are not available.';
const CREDIT = '© OpenMapTiles';

const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
const fetchStyle = jest.spyOn(globalThis, 'fetch');
const answer = () => fetchStyle.mockImplementation(async () => Response.json(remote));
let changeAppState: (state: AppStateStatus) => void;

const tick = (seconds: number) => act(() => jest.advanceTimersByTimeAsync(seconds * 1000));
const tell = (event: keyof MapProps) => act(() => (mockMap[event] as () => void)());
const tileFails = () =>
  act(() => void mockLog({ message: '[Style]: Failed to load tile 15/8218/11925 for source x: ' }));
const appState = (state: AppStateStatus) =>
  act(() => {
    AppState.currentState = state;
    changeAppState(state);
  });
const shown = () => JSON.parse(mockMap.mapStyle) as typeof remote;

beforeEach(async () => {
  mockKept = [];
  jest.useFakeTimers();
  jest.clearAllMocks();
  fetchStyle.mockRejectedValue(new Error('no network'));
  AppState.currentState = 'active';
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) } as never;
  });
  changeAppState = (state) => listeners.forEach((listener) => listener(state));
  mockMaps = 0;
  await render(<RouteScreen route={syntheticRoute} />);
  expect(mockMap.mapStyle).toBe(MAP_STYLE_URL);
});
afterEach(() => jest.useRealTimers());

test('without the style the route is drawn on a plain background', async () => {
  await tell('onDidFailLoadingMap');
  expect(shown()).toMatchObject({ sources: {}, layers: [{ type: 'background' }] });
  expect(mockMaps).toBe(2);
  expect(mockLine).toEqual(toLineString(syntheticRoute));
  expect(screen.getByText(MISSING)).toBeTruthy();
  expect(screen.queryByText(CREDIT)).toBeNull();
});

test('a style that never answers is not waited for', async () => {
  await tick(4.9);
  expect(screen.queryByText(MISSING)).toBeNull();
  await tick(0.2);
  expect(screen.getByText(MISSING)).toBeTruthy();
  expect(shown().sources).toEqual({});
});

test('the style is asked for with growing pauses, and announced once', async () => {
  await tell('onDidFailLoadingMap');
  await tell('onDidFinishLoadingStyle');
  const asked: number[] = [];
  for (let second = 1; second <= 260; second++) {
    const before = fetchStyle.mock.calls.length;
    await tick(1);
    if (fetchStyle.mock.calls.length > before) asked.push(second);
  }
  expect(asked).toEqual([2, 6, 14, 30, 60, 90, 120, 150, 180, 210, 240]);
  expect(announce.mock.calls).toEqual([[MISSING]]);
});

test('a request that is given up counts towards the pause', async () => {
  await tell('onDidFailLoadingMap');
  await tell('onDidFinishLoadingStyle');
  await tick(30);
  expect(fetchStyle).toHaveBeenCalledTimes(4);
  // Given up after 20 s, as when the answer takes too long.
  fetchStyle.mockImplementation(
    (_, init) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('given up'))),
      ),
  );
  await tick(30);
  expect(fetchStyle).toHaveBeenCalledTimes(5);
  answer();
  await tick(29);
  expect(fetchStyle).toHaveBeenCalledTimes(5);
  expect(shown().sources).toEqual({});
  await tick(1);
  expect(fetchStyle).toHaveBeenCalledTimes(6);
  expect(Object.values(shown().sources)).toEqual([remote.sources.tiles]);
});

test('a second map without the style is not announced again', async () => {
  await tell('onDidFailLoadingMap');
  await render(
    <SafeAreaProvider>
      <TrackMap stretches={[syntheticRoute]} live={false} id={1} />
    </SafeAreaProvider>,
  );
  await tell('onDidFailLoadingMap');
  expect(screen.getByText(MISSING)).toBeTruthy();
  expect(announce.mock.calls).toEqual([[MISSING]]);
});

test('when the style answers, the same map shows it, with its credit', async () => {
  await tell('onDidFailLoadingMap');
  await tell('onDidFinishLoadingStyle');
  // A login page answers, but not with a style.
  fetchStyle.mockImplementation(async () => new Response('<html></html>'));
  await tick(2);
  expect(shown().sources).toEqual({});
  answer();
  await tick(4);
  expect(Object.values(shown().sources)).toEqual([remote.sources.tiles]);
  expect(screen.getByText(CREDIT)).toBeTruthy();
  await tell('onDidFinishLoadingStyle');
  await tell('onDidFinishLoadingMap');
  expect(screen.queryByText(MISSING)).toBeNull();
  expect(mockMaps).toBe(2);
  await tick(300);
  expect(fetchStyle).toHaveBeenCalledTimes(2);
});

test('a cached style stays when it cannot be renewed', async () => {
  await tell('onDidFinishLoadingStyle');
  await tell('onDidFailLoadingMap');
  await tick(10);
  expect(mockMap.mapStyle).toBe(MAP_STYLE_URL);
  expect(screen.queryByText(MISSING)).toBeNull();
  expect(fetchStyle).not.toHaveBeenCalled();
});

test('failed tiles are asked for again, and what is there stays with its credit', async () => {
  answer();
  await tell('onDidFinishLoadingStyle');
  await tileFails();
  await tell('onDidFinishLoadingMap');
  expect(mockMap.mapStyle).toBe(MAP_STYLE_URL);
  expect(screen.getByText(GAPS)).toBeTruthy();
  expect(screen.getByText(CREDIT)).toBeTruthy();

  await tick(2);
  const [first] = Object.keys(shown().sources);
  expect(first).not.toBe('tiles');
  expect(shown().layers).toEqual([remote.layers[0], { ...remote.layers[1], source: first }]);
  await tell('onDidFinishLoadingStyle');
  await tileFails();
  await tell('onDidFinishLoadingMap');
  await tick(3);
  expect(fetchStyle).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(Object.keys(shown().sources)).not.toContain(first);
  expect(screen.getByText(GAPS)).toBeTruthy();

  await tell('onDidFinishLoadingStyle');
  await tell('onDidFinishLoadingMap');
  expect(screen.queryByText(GAPS)).toBeNull();
  expect(announce.mock.calls).toEqual([[GAPS]]);
  expect(mockMaps).toBe(1);
});

test('nothing is asked for in the background', async () => {
  await tell('onDidFailLoadingMap');
  await tell('onDidFinishLoadingStyle');
  await appState('background');
  expect(mockConnected).toHaveBeenLastCalledWith(false);
  await tick(600);
  expect(fetchStyle).not.toHaveBeenCalled();
  await appState('active');
  expect(mockConnected).toHaveBeenLastCalledWith(true);
  expect(fetchStyle).toHaveBeenCalledTimes(1);
});

describe('with a kept map', () => {
  const [west, south, east, north] = bounds(syntheticRoute);
  const middle = { lat: (south + north) / 2, lon: (west + east) / 2 };
  const map: KeptMap = {
    id: 'a',
    box: [west - 0.2, south - 0.2, east + 0.2, north + 0.2],
    keptAt: 1,
    style: { version: 8, sources: {}, layers: [], name: 'kept' },
    state: 'kept',
    share: 1,
    bytes: 1,
    letters: 1,
  };
  const keep = (maps: KeptMap[]) =>
    act(() => {
      mockKept = maps;
      mockKeptChanged.forEach((listener) => listener());
    });
  const look = (lat: number, lon: number, half = 0.01) =>
    act(() =>
      mockMap.onRegionDidChange({
        nativeEvent: {
          center: [lon, lat],
          bounds: [lon - half, lat - half, lon + half, lat + half],
          zoom: 14,
        },
      }),
    );
  const isKept = () => mockMap.mapStyle === JSON.stringify(map.style);

  test('it is shown instead of the plain background, without a notice or requests', async () => {
    await keep([map]);
    await tell('onDidFailLoadingMap');
    expect(isKept()).toBe(true);
    expect(mockMaps).toBe(2);
    expect(screen.getByText(CREDIT)).toBeTruthy();
    await tell('onDidFinishLoadingStyle');
    // Letters that are out of date and cannot be renewed.
    await tileFails();
    await tell('onDidFinishLoadingMap');
    await tick(300);
    await appState('background');
    await appState('active');
    expect(isKept()).toBe(true);
    expect(screen.queryByText(GAPS)).toBeNull();
    expect(screen.queryByText(MISSING)).toBeNull();
    expect(fetchStyle).not.toHaveBeenCalled();
    expect(mockLine).toEqual(toLineString(syntheticRoute));
  });

  test('it is shown when tiles fail, also when it is known only later', async () => {
    await tell('onDidFinishLoadingStyle');
    await tileFails();
    expect(screen.getByText(GAPS)).toBeTruthy();
    await keep([map]);
    expect(isKept()).toBe(true);
    // The style before it had loaded, so the map stays the same.
    expect(mockMaps).toBe(1);
    expect(screen.queryByText(GAPS)).toBeNull();
    await tick(300);
    expect(fetchStyle).not.toHaveBeenCalled();
  });

  test('one that is still loading, or lies elsewhere, is not used', async () => {
    await keep([
      { ...map, state: 'loading' },
      { ...map, id: 'b', box: [10, 10, 11, 11] },
    ]);
    await tell('onDidFailLoadingMap');
    expect(shown()).toMatchObject({ layers: [{ type: 'background' }] });
    expect(screen.getByText(MISSING)).toBeTruthy();
  });

  test('beyond its edge the map of the server is asked for, and is taken when it comes', async () => {
    await keep([map]);
    await tell('onDidFailLoadingMap');
    await tell('onDidFinishLoadingStyle');
    await look(middle.lat, middle.lon);
    await tick(60);
    expect(fetchStyle).not.toHaveBeenCalled();
    answer();
    await look(middle.lat + 5, middle.lon);
    expect(isKept()).toBe(true);
    await tick(2);
    expect(Object.values(shown().sources)).toEqual([remote.sources.tiles]);
  });

  test('a map with a connection stays that of the server', async () => {
    await keep([map]);
    await tell('onDidFinishLoadingStyle');
    await tell('onDidFinishLoadingMap');
    await look(middle.lat, middle.lon);
    await tick(10);
    expect(mockMap.mapStyle).toBe(MAP_STYLE_URL);
  });
});
