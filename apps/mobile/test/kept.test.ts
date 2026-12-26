import type { OfflinePackStatus } from '@maplibre/maplibre-react-native';
import type { StyleSpecification } from 'maplibre-gl';
import { areaOf, countTiles, type Box } from '../src/kept/area';

const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    map: { type: 'vector', tiles: ['https://tiles.example/week-1/{z}/{x}/{y}.pbf'], maxzoom: 14 },
  },
  layers: [],
};
const NEWER = {
  ...STYLE,
  sources: { map: { ...STYLE.sources['map'], tiles: ['https://tiles.example/week-2/{z}'] } },
} as StyleSpecification;
const BOX = areaOf([-89.8, 43.38, -89.68, 43.46]) as Box;
const TILES = countTiles(BOX, STYLE.sources);
/** With the style, letters and icons. */
const FILES = TILES + 296;

interface Pack {
  id: string;
  bounds: number[];
  metadata: Record<string, unknown>;
  status: () => Promise<OfflinePackStatus>;
  pause: jest.Mock;
  resume: jest.Mock;
}
type Listener = (pack: { id: string }, more: unknown) => void;
let mockPacks: Pack[];
let mockStatus: Partial<OfflinePackStatus>;
let mockFree: number;
/** How often the store still fails, and whether MapLibre was set up before it was asked. */
let mockFailures = 0;
let mockReady = false;
const mockListeners = new Map<string, [Listener, Listener]>();
const mockCalls: string[] = [];
const mockPack = (id: string, bounds: number[], metadata: Record<string, unknown>): Pack => ({
  id,
  bounds,
  metadata,
  status: async () => status(id),
  pause: jest.fn(async () => void mockCalls.push('pause')),
  resume: jest.fn(async () => void mockCalls.push('resume')),
});
const status = (id: string): OfflinePackStatus => ({
  id,
  state: 'active',
  percentage: 0,
  completedResourceCount: 0,
  completedResourceSize: 0,
  completedTileCount: 0,
  completedTileSize: 0,
  requiredResourceCount: FILES,
  ...mockStatus,
});
jest.mock('@maplibre/maplibre-react-native', () => ({
  OfflineManager: {
    getPacks: async () => {
      if (!mockReady) throw new Error('Using MapView requires calling MapLibre.getInstance');
      if (mockFailures-- > 0) throw new Error('at 43.418, -89.745');
      return mockPacks;
    },
    createPack: async (
      options: { mapStyle: string; bounds: number[]; metadata: Record<string, unknown> },
      progress: Listener,
      error: Listener,
    ) => {
      mockCalls.push(`create ${options.mapStyle}`);
      const pack = mockPack(`pack-${mockPacks.length}`, options.bounds, options.metadata);
      mockPacks.push(pack);
      mockListeners.set(pack.id, [progress, error]);
      return pack;
    },
    addListener: async (id: string, progress: Listener, error: Listener) => {
      mockCalls.push(`go on ${id}`);
      mockListeners.set(id, [progress, error]);
    },
    removeListener: (id: string) => mockListeners.delete(id),
    deletePack: async (id: string) => {
      mockCalls.push(`delete ${id}`);
      mockPacks = mockPacks.filter((pack) => pack.id !== id);
    },
  },
}));
jest.mock('../modules/kept-map', () => ({
  keptMap: {
    ready: async () => void (mockReady = true),
    putStyle: async (url: string) => void mockCalls.push(`put ${url}`),
  },
}));
jest.mock('expo-file-system', () => ({
  Paths: {
    get availableDiskSpace() {
      return mockFree;
    },
  },
}));

const second = (seconds = 1) => jest.advanceTimersByTimeAsync(seconds * 1000);
const DONE = {
  state: 'complete',
  completedResourceCount: FILES,
  completedResourceSize: 8_000_000,
  completedTileCount: TILES,
  completedTileSize: 1_100_000,
} as const;

/** As after a start of the app. */
function load() {
  jest.resetModules();
  mockListeners.clear();
  const { kept } = jest.requireActual<typeof import('../src/kept/kept')>('../src/kept/kept');
  const { keptFor } =
    jest.requireActual<typeof import('../src/kept/useKept')>('../src/kept/useKept');
  return { kept, keptFor };
}

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  mockPacks = [];
  mockStatus = {};
  mockFree = 5e9;
  mockFailures = 0;
  mockReady = false;
  mockCalls.length = 0;
});
afterEach(() => jest.useRealTimers());

test('a kept map has its own style, is followed to the end and says its real size', async () => {
  const { kept } = load();
  expect(await kept.keep(BOX, STYLE, 9e6)).toBeUndefined();
  const [put, create] = mockCalls;
  expect(put).toMatch(/^put https:/);
  expect(create).toBe(put?.replace('put', 'create'));
  expect(mockPacks[0]?.metadata['style']).toEqual(STYLE);

  mockStatus = { completedResourceCount: FILES / 2 };
  await second();
  expect(kept.maps()).toMatchObject([{ state: 'loading', share: 0.5 }]);
  mockStatus = DONE;
  await second();
  expect(kept.maps()).toMatchObject([{ state: 'kept', bytes: 1_100_000, letters: 6_900_000 }]);
});

test('one that ends without all of its tiles is not taken for complete', async () => {
  const { kept } = load();
  await kept.keep(BOX, STYLE, 9e6);
  mockStatus = { ...DONE, completedTileCount: TILES - 1 };
  await second();
  expect(kept.maps()).toMatchObject([{ state: 'broken' }]);
});

test('the limits are kept before anything is loaded', async () => {
  const { kept } = load();
  expect(await kept.keep([-90.3, 43, -89, 44], STYLE, 9e6)).toBe('too large');
  expect(await kept.keep(BOX, STYLE, 40_000_001)).toBe('too large');
  mockFree = 110e6;
  expect(await kept.keep(BOX, STYLE, 9e6)).toBe('no space');
  expect(mockCalls).toEqual([]);
});

test('one at a time', async () => {
  const { kept } = load();
  await kept.keep(BOX, STYLE, 9e6);
  expect(await kept.keep(BOX, STYLE, 9e6)).toBe('failed');
  expect(mockPacks).toHaveLength(1);
});

test('a download that becomes larger than allowed is stopped and removed', async () => {
  const { kept } = load();
  await kept.keep(BOX, STYLE, 9e6);
  // Told by MapLibre, because timers rest in the background.
  mockListeners.get('pack-0')?.[0](
    { id: 'pack-0' },
    { ...status('pack-0'), completedResourceSize: 50_000_001 },
  );
  await second();
  expect(mockCalls.at(-1)).toBe('delete pack-0');
  expect(kept.maps()).toEqual([]);
  expect(kept.stopped()).toBe(true);
});

test('a lost connection is said, and the requests are made anew after a while', async () => {
  const { kept } = load();
  await kept.keep(BOX, STYLE, 9e6);
  mockStatus = { completedResourceCount: 100 };
  await second();
  mockListeners.get('pack-0')?.[1]({ id: 'pack-0' }, { message: 'at 43.418, -89.745' });
  expect(kept.maps()).toMatchObject([{ problem: 'connection' }]);
  await second(28);
  expect(mockCalls).not.toContain('pause');
  await second(3);
  expect(mockCalls.slice(-2)).toEqual(['pause', 'resume']);
  // It counts what it has again: the share does not fall, and that is no connection.
  const { share } = kept.maps()[0] ?? {};
  for (const completedResourceCount of [10, 100]) {
    mockStatus = { completedResourceCount };
    await second();
    expect(kept.maps()).toMatchObject([{ problem: 'connection', share }]);
  }
  mockStatus = { completedResourceCount: 101 };
  await second();
  expect(kept.maps()[0]?.problem).toBeUndefined();
});

test('files that are counted late do not hide a lost connection', async () => {
  const { kept } = load();
  await kept.keep(BOX, STYLE, 9e6);
  mockListeners.get('pack-0')?.[1]({ id: 'pack-0' }, {});
  mockStatus = { completedResourceCount: 20 };
  await second();
  expect(kept.maps()).toMatchObject([{ problem: 'connection' }]);
  await second(5);
  mockStatus = { completedResourceCount: 21 };
  await second();
  expect(kept.maps()[0]?.problem).toBeUndefined();
});

test('kept maps are read again when the store failed, without a place in the log', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockPacks = [mockPack('a', [...BOX], { keptAt: 5, style: STYLE })];
  mockStatus = { ...DONE, state: 'inactive' };
  mockFailures = 2;
  const { kept } = load();
  kept.start();
  await second(0);
  expect(kept.maps()).toEqual([]);
  await second(3);
  expect(kept.maps()).toMatchObject([{ id: 'a', state: 'kept' }]);
  expect(warn).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/43|89/);
  warn.mockRestore();
});

test('one map that cannot be read does not hide the others, and comes later', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const [bad, good] = [6, 5].map((keptAt) =>
    mockPack(`at ${keptAt}`, [...BOX], { keptAt, style: STYLE }),
  ) as [Pack, Pack];
  mockPacks = [bad, good];
  mockStatus = { ...DONE, state: 'inactive' };
  bad.status = async () => Promise.reject(new Error('Status is null'));
  const { kept } = load();
  kept.start();
  await second(0);
  expect(kept.maps().map(({ id }) => id)).toEqual(['at 5']);
  bad.status = async () => status(bad.id);
  await second();
  expect(kept.maps().map(({ id }) => id)).toEqual(['at 6', 'at 5']);
  warn.mockRestore();
});

test('a full phone pauses it until there is space', async () => {
  const { kept } = load();
  await kept.keep(BOX, STYLE, 9e6);
  mockFree = 99e6;
  await second(3);
  expect(kept.maps()).toMatchObject([{ problem: 'space' }]);
  expect(mockCalls.filter((call) => call === 'pause')).toHaveLength(1);
  mockFree = 5e9;
  await second();
  expect(mockCalls.at(-1)).toBe('resume');
  expect(kept.maps()[0]?.problem).toBeUndefined();
});

test('after a restart what was not finished goes on, and nothing else is asked', async () => {
  mockPacks = [mockPack('a', [...BOX], { keptAt: 5, style: STYLE })];
  mockStatus = { state: 'inactive', completedResourceCount: 20, completedTileCount: 20 };
  const { kept } = load();
  kept.start();
  await second(0);
  expect(mockCalls).toEqual(['put https://tiles.openfreemap.org/kept-by-mkfa/5', 'go on a']);
  mockStatus = DONE;
  await second();
  expect(kept.maps()).toMatchObject([{ id: 'a', state: 'kept' }]);

  mockCalls.length = 0;
  mockStatus = { ...DONE, state: 'inactive' };
  const again = load().kept;
  again.start();
  again.start();
  await second(5);
  expect(again.maps()).toMatchObject([{ id: 'a', state: 'kept' }]);
  expect(mockCalls).toEqual([]);
});

test('deleting takes it from the store and from the list', async () => {
  const { kept } = load();
  await kept.keep(BOX, STYLE, 9e6);
  mockStatus = DONE;
  await second();
  await kept.remove('pack-0');
  expect(mockPacks).toEqual([]);
  expect(kept.maps()).toEqual([]);
});

test('the kept map for a view: around its centre, and best one that has all of it', async () => {
  const wide = areaOf([-89.9, 43.3, -89.6, 43.5]) as Box;
  mockPacks = [
    mockPack('new', [...BOX], { keptAt: 9, style: NEWER }),
    mockPack('old', [...wide], { keptAt: 5, style: STYLE }),
    mockPack('same week', [...wide], { keptAt: 4, style: { ...STYLE } }),
    mockPack('of another app', [...wide], {}),
  ];
  mockStatus = { ...DONE, state: 'inactive', completedTileCount: 1000 };
  const { kept, keptFor } = load();
  kept.start();
  await second(0);
  expect(kept.maps().map(({ id }) => id)).toEqual(['new', 'old', 'same week']);
  expect(kept.maps()[1]?.style).toBe(kept.maps()[2]?.style);

  const centre = { lat: 43.42, lon: -89.74 };
  expect(keptFor({ centre })).toEqual({ style: NEWER, whole: true });
  expect(keptFor({ centre, box: [-89.75, 43.41, -89.73, 43.43], zoom: 15 })?.style).toEqual(NEWER);
  // Reaches over the edge of the newer one.
  expect(keptFor({ centre, box: [-89.85, 43.35, -89.65, 43.48], zoom: 13 })).toEqual({
    style: STYLE,
    whole: true,
  });
  expect(keptFor({ centre, box: [-90.4, 42.9, -89, 43.9], zoom: 11 })).toEqual({
    style: NEWER,
    whole: false,
  });
  expect(keptFor({ centre: { lat: 44, lon: -89.74 } })).toBeUndefined();
});
