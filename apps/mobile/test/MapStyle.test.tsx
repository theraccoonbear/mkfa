import { act, render, screen } from '@testing-library/react-native';
import type { LatLon } from '@mkfa/core';
import geodesic from 'geographiclib-geodesic';
import { useEffect } from 'react';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FacingStore } from '../src/facing/useFacing';
import { bounds, toLineString } from '../src/geo';
import type { KeptMap } from '../src/kept/types';
import { MAP_STYLE_URL } from '../src/mapStyle';
import { TrackMap } from '../src/RouteMap';
import { SYMBOL_SVGS } from '../src/mapSymbols';
import { RouteScreen } from '../src/RouteScreen';
import { syntheticRoute } from '../src/syntheticRoute';

// Not imported: with the types of Node, those of the app would change.
const { readFileSync } = jest.requireActual<{
  readFileSync(path: string): Uint8Array<ArrayBuffer>;
}>('node:fs');
/** A file of the kit; jest runs in the directory of the app. */
const svgOf = (name: string) => String(readFileSync(`../../assets/brand/map-symbols/${name}.svg`));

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
const mockSources = new Map<string, unknown>();
interface LayerProps {
  type: string;
  layout?: object;
  paint?: object;
  beforeId?: string;
  afterId?: string;
}
const mockLayers = new Map<string, LayerProps>();
let mockLog: (event: { message: string }) => boolean;
const mockConnected = jest.fn();
jest.mock('@maplibre/maplibre-react-native', () => ({
  Camera: () => null,
  GeoJSONSource: ({ id, data, children }: { id: string; data: unknown; children: unknown }) => {
    mockLine = data;
    mockSources.set(id, data);
    return children;
  },
  Images: () => null,
  Layer: ({ id, ...layer }: { id: string; type: string }) => {
    mockLayers.set(id, layer);
    return null;
  },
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

test('the cone points where the phone faces, as long at every zoom', async () => {
  const facing = new FacingStore();
  const at = { lat: 43.418, lon: -89.745 };
  await render(
    <SafeAreaProvider>
      <TrackMap stretches={[[at]]} live id={1} facing={facing} />
    </SafeAreaProvider>,
  );
  expect(mockSources.get('facing')).toEqual({ type: 'FeatureCollection', features: [] });
  await act(() => facing.set({ state: 'known', bearing: 350, width: 60 }));
  const arc = () => {
    const cone = mockSources.get('facing') as GeoJSON.Polygon;
    const [middle, ...rest] = cone.coordinates[0] ?? [];
    expect(middle).toEqual([at.lon, at.lat]);
    expect(rest.pop()).toEqual(middle);
    return rest.map(([lon = 0, lat = 0]) => {
      const { azi1 = 0, s12 = 0 } = geodesic.Geodesic.WGS84.Inverse(at.lat, at.lon, lat, lon);
      return { azimuth: azi1, metres: s12 };
    });
  };
  const before = arc();
  // From 320 to 20 degrees. The drawing is within half a degree and a percent of the ellipsoid.
  expect(Math.abs((before[0]?.azimuth ?? 0) - -40)).toBeLessThan(0.5);
  expect(Math.abs((before.at(-1)?.azimuth ?? 0) - 20)).toBeLessThan(0.5);
  // By OpenStreetMap's table a point of 256-pixel tiles is 1.194 m at zoom 17 on the equator, and
  // MapLibre's zoom 16 has the same scale.
  await act(() =>
    mockMap.onRegionDidChange({
      nativeEvent: { center: [at.lon, at.lat], bounds: [-90, 43, -89, 44], zoom: 16 },
    }),
  );
  const wanted = 56 * 1.194 * Math.cos((at.lat * Math.PI) / 180);
  for (const { metres } of arc()) expect(Math.abs(metres / wanted - 1)).toBeLessThan(0.01);
  for (const [i, { metres }] of arc().entries()) {
    expect((before[i]?.metres ?? 0) / metres).toBeCloseTo(2);
  }
  await act(() => facing.set({ state: 'unreliable' }));
  expect(mockSources.get('facing')).toEqual({ type: 'FeatureCollection', features: [] });
});

describe('the symbols of the kit', () => {
  const [a, b, c] = syntheticRoute as [LatLon, LatLon, LatLon];
  const at = ({ lat, lon }: LatLon) => [lon, lat];
  const image = (layer: string) =>
    (mockLayers.get(layer)?.layout as { 'icon-image'?: string } | undefined)?.['icon-image'];
  const show = async (track: Partial<React.ComponentProps<typeof TrackMap>>) => {
    mockSources.clear();
    mockLayers.clear();
    await render(
      <SafeAreaProvider>
        <TrackMap stretches={[[a, b], [c]]} live={false} id={1} {...track} />
      </SafeAreaProvider>,
    );
  };

  test('a finished recording has its start and its end', async () => {
    await show({});
    expect(mockSources.get('first')).toEqual({ type: 'MultiPoint', coordinates: [at(a)] });
    expect(image('route-start')).toBe('route-start');
    expect(mockSources.get('last')).toEqual({ type: 'Point', coordinates: at(c) });
    expect(image('route-end')).toBe('route-end');
    expect(mockLayers.has('position')).toBe(false);
    // The end lies on the start where a route comes back to it.
    const layers = [...mockLayers.keys()];
    expect(layers.indexOf('route-end')).toBeGreaterThan(layers.indexOf('route-start'));
  });

  test('while recording, the last point is the position, with the circles of the kit', async () => {
    await show({ live: true });
    expect(mockSources.get('first')).toEqual({ type: 'MultiPoint', coordinates: [at(a)] });
    expect(mockSources.get('last')).toEqual({ type: 'Point', coordinates: at(c) });
    expect(mockLayers.has('route-end')).toBe(false);
    const circles = [
      ...svgOf('01-current-position').matchAll(
        /<circle cx="12" cy="12" r="([\d.]+)" fill="(#\w+)"/g,
      ),
    ].map(([, radius, colour = '']) => ({ radius: Number(radius), colour: colour.toLowerCase() }));
    const [ring, disc, dot] = circles;
    expect(circles).toHaveLength(3);
    const outer = mockLayers.get('position-ring')?.paint as Record<string, number | string>;
    const inner = mockLayers.get('position')?.paint as Record<string, number | string>;
    expect(Number(outer['circle-radius']) + Number(outer['circle-stroke-width'])).toBe(
      ring?.radius,
    );
    expect(outer['circle-stroke-color']).toBe(ring?.colour);
    expect({ radius: outer['circle-radius'], colour: outer['circle-color'] }).toEqual(disc);
    expect({ radius: inner['circle-radius'], colour: inner['circle-color'] }).toEqual(dot);
  });

  test('a single point has no start beside it', async () => {
    await show({ stretches: [[a]], live: true });
    expect(mockSources.get('first')).toEqual({ type: 'MultiPoint', coordinates: [] });
    expect(mockSources.get('last')).toEqual({ type: 'Point', coordinates: at(a) });
  });

  test('received positions are crosses where left out and diamonds where moved', async () => {
    await show({ corrected: { leftOut: [a], moved: [b] } });
    expect(mockSources.get('leftOut')).toEqual({ type: 'MultiPoint', coordinates: [at(a)] });
    expect(image('leftOut-symbols')).toBe('fix-left-out');
    expect(mockSources.get('moved')).toEqual({ type: 'MultiPoint', coordinates: [at(b)] });
    expect(image('moved-symbols')).toBe('fix-corrected');
  });

  test('a ring marks where the line ends and goes on without a position between', async () => {
    await show({});
    expect(mockSources.get('gapEnds')).toEqual({ type: 'MultiPoint', coordinates: [] });
    await show({ gapEnds: [a, b] });
    expect(mockSources.get('gapEnds')).toEqual({ type: 'MultiPoint', coordinates: [at(a), at(b)] });
    expect(mockLayers.get('gap-ends')?.type).toBe('circle');
  });

  test.each([true, false])(
    'layers added in any order lie in the same one (live: %s)',
    async (live) => {
      // What MapLibre React Native does: a layer waits for the neighbour that it names.
      const stackOf = (order: readonly string[]) => {
        const stack: string[] = [];
        const waiting = new Map<string, string[]>();
        const add = (id: string) => {
          const { beforeId, afterId } = mockLayers.get(id) ?? {};
          const neighbour = beforeId ?? afterId;
          if (neighbour && !stack.includes(neighbour)) {
            waiting.set(neighbour, [...(waiting.get(neighbour) ?? []), id]);
            return;
          }
          const at = neighbour ? stack.indexOf(neighbour) + (afterId ? 1 : 0) : stack.length;
          stack.splice(at, 0, id);
          waiting.get(id)?.forEach(add);
        };
        order.forEach(add);
        return stack;
      };
      await show({ live, followed: [] });
      const wanted = [
        'parcel-fill',
        'parcel-edge',
        'parcel-line',
        'followed-edge',
        'followed-line',
        'followed-middle',
        'track-1-0-0-line',
        'gap-ends',
        'leftOut-symbols',
        'moved-symbols',
        'route-start',
        ...(live
          ? ['facing-fill', 'facing-edge', 'facing-line', 'position-ring', 'position']
          : ['route-end']),
      ];
      const layers = [...mockLayers.keys()];
      expect(stackOf(layers)).toEqual(wanted);
      for (let i = 0; i < layers.length; i++) {
        const turned = [...layers.slice(i), ...layers.slice(0, i)];
        expect(stackOf(turned)).toEqual(wanted);
        expect(stackOf(turned.reverse())).toEqual(wanted);
      }
    },
  );

  test.each([
    ['route-start', '02-start-point', '02_start_point'],
    ['route-end', '03-end-point', '03_end_point'],
    ['fix-corrected', '04-corrected-gps-point', '04_corrected_gps_point'],
    ['fix-left-out', '05-left-out-gps-point', '05_left_out_gps_point'],
  ] as const)('%s is the symbol of the sheet, as SVG and as PNG', (name, svg, id) => {
    const shapes = (text: string) => text.match(/<(?!svg|g)\w+ [^>]*>/g);
    const group = svgOf('sheet').split(`<g id="symbol-${id}"`)[1]?.split('</g>')[0] ?? '';
    expect(shapes(group)?.length).toBeGreaterThan(2);
    expect(shapes(svgOf(svg))).toEqual(shapes(group));
    expect(shapes(SYMBOL_SVGS[name])).toEqual(shapes(group));
    for (const scale of [1, 2, 3]) {
      const png = readFileSync(`assets/map/${name}${scale === 1 ? '' : `@${scale}x`}.png`);
      // Width and height, by the PNG specification.
      const size = new DataView(png.buffer, png.byteOffset);
      expect([size.getUint32(16), size.getUint32(20)]).toEqual([24 * scale, 24 * scale]);
    }
  });
});
