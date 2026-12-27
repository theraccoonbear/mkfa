import { act, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { toLineString } from '../src/geo';
import { MAP_STYLE_URL } from '../src/mapStyle';
import { TrackMap } from '../src/RouteMap';
import { RouteScreen } from '../src/RouteScreen';
import { syntheticRoute } from '../src/syntheticRoute';

interface MapProps {
  mapStyle: string;
  onDidFinishLoadingStyle: () => void;
  onDidFailLoadingMap: () => void;
  onDidFinishLoadingMap: () => void;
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

test('the picture for no signal shows only where it hides nothing', async () => {
  const picture = () => screen.queryByTestId('no-signal', { includeHiddenElements: true });
  await tell('onDidFailLoadingMap');
  expect(screen.getByText(MISSING)).toBeTruthy();
  expect(picture()).toBeNull();

  const track = (stretches: (typeof syntheticRoute)[], followed: (typeof syntheticRoute)[]) => (
    <SafeAreaProvider>
      <TrackMap stretches={stretches} followed={followed} live id={1} />
    </SafeAreaProvider>
  );
  const { rerender } = await render(track([], []));
  expect(picture()).toBeNull();
  await tell('onDidFailLoadingMap');
  expect(screen.getByText(MISSING)).toBeTruthy();
  expect(picture()).toBeTruthy();
  await rerender(track([], [syntheticRoute]));
  expect(picture()).toBeNull();
  await rerender(track([], []));
  expect(picture()).toBeTruthy();
  await rerender(track([syntheticRoute], []));
  expect(picture()).toBeNull();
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
