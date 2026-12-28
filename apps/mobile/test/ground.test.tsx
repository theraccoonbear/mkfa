import { heightChange } from '@mkfa/core';
import { TERRAIN_THRESHOLD } from '@mkfa/core/terrain';
import { act, render, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type { Fix, Recording } from '../modules/recorder';
import { createExamples } from '../src/history/examples';
import { RecordingScreen } from '../src/history/RecordingScreen';
import { TERRAIN_URL } from '../src/history/terrainTiles';
import { T0, walk } from './walk';

jest.mock('@mkfa/core', () => ({
  ...jest.requireActual('@mkfa/core'),
  // Jest cannot load the model, which is an import() in packages/core.
  loadGeoid: async () => ({
    height: () => -35,
    elevation: ({ altitude }: { altitude?: number }) =>
      altitude === undefined ? undefined : altitude + 35,
  }),
}));
jest.mock('@maplibre/maplibre-react-native', () => {
  const Stub = ({ children }: { children?: unknown }) => children ?? null;
  return {
    Camera: Stub,
    GeoJSONSource: () => null,
    Images: () => null,
    Layer: Stub,
    LogManager: { onLog: () => undefined },
    Map: Stub,
    NetworkManager: { setConnected: () => undefined },
  };
});
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

// Not imported: with the types of Node, those of the app would change.
const { readFileSync } = jest.requireActual<{ readFileSync(path: string): Uint8Array }>('node:fs');
/** Jest runs in the directory of the app. */
const fixture = (name: string) =>
  readFileSync(`../../packages/core/test/fixtures/terrain/${name.replaceAll('/', '-')}`);
/** By USGS 3DEP, for every 5 m of the way that walk() goes. */
const SURVEY = (JSON.parse(String(fixture('3dep.json'))) as Record<string, number[]>)[
  'straight walk'
];
const STEPS = 300;
const surveyed = heightChange((SURVEY ?? []).slice(0, STEPS * 2 + 1), TERRAIN_THRESHOLD);

/** 3 km whose received altitude swings by 80 m, every 40 fixes. */
const fixes = walk(0, STEPS + 1).map((fix, i) => ({
  ...fix,
  altitude: 300 + 40 * Math.sin((i * Math.PI) / 20),
}));

const asked: string[] = [];
let waiting = 0;
let most = 0;
const recorded = async (name: string) => {
  const file = new Uint8Array(fixture(name));
  // The one of Jest takes real time to read, which the clock here does not wait for.
  return { ok: true, status: 200, arrayBuffer: async () => file.buffer } as Response;
};
/** Answers after a tenth of a second. */
function answer(how: (name: string) => Promise<Response>) {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (!url.startsWith(TERRAIN_URL)) throw new Error('not asked for here');
    const name = url.slice(TERRAIN_URL.length + 1);
    asked.push(name);
    most = Math.max(most, ++waiting);
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return await how(name);
    } finally {
      waiting--;
    }
  });
}
const offline = async () => {
  throw new TypeError('Network request failed: 13/2053/2997');
};

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
async function open(points: readonly Fix[] = fixes, seconds = STEPS * 5, imported = false) {
  const recording: Recording = {
    id: 1,
    startedAt: T0,
    endedAt: T0 + seconds * 1000,
    segments: [{ id: 1, cause: 'START', startedAt: T0, endedAt: T0 + seconds * 1000 }],
    ...(imported && { imported }),
  };
  const source = {
    ...createExamples(),
    find: async () => recording,
    fixes: async (_: number, after: number) => points.filter(({ id }) => id > after),
  };
  const shown = await render(<RecordingScreen source={source} id={1} back={() => undefined} />);
  await pass(1500);
  return shown;
}
const metres = (label: string) =>
  Number(
    /\d+/.exec(
      String(screen.getByLabelText(new RegExp(`^${label} \\d+ metres$`)).props.accessibilityLabel),
    )?.[0],
  );
const byGround = () => screen.queryByText(/^Height of the ground under the route/) !== null;
const byGps = () => screen.queryByText(/^An estimate by GPS/) !== null;
const announced = () =>
  screen.queryByText(/^The heights of the ground are not loaded yet/) !== null;
/** 7 whole swings of 80 m and one from the middle, smoothed a little. */
const expectGps = () => {
  expect(byGps()).toBe(true);
  expect(metres('Climb')).toBeGreaterThan(500);
};
const expectGround = () => {
  expect(byGround()).toBe(true);
  expect(byGps()).toBe(false);
  for (const [label, expected] of [
    ['Climb', surveyed?.gain],
    ['Descent', surveyed?.loss],
  ] as const) {
    expect(Math.abs(metres(label) - (expected ?? NaN))).toBeLessThan((expected ?? NaN) * 0.1);
  }
};

let log: jest.SpyInstance[];
beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  asked.length = 0;
  waiting = most = 0;
  log = (['log', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level));
});
afterEach(() => {
  for (const spy of log) expect(spy).not.toHaveBeenCalled();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('climb, descent and profile are those of the ground, with the credit', async () => {
  answer(recorded);
  await open();
  expectGround();
  expect(screen.getByRole('link', { name: 'Terrain Tiles' })).toBeTruthy();
  expect(screen.getByText(/courtesy of the U\.S\. Geological Survey/)).toBeTruthy();
  expect(screen.getByText(/Climbs and descents of 3 m or less are not counted/)).toBeTruthy();
  expect(screen.getByRole('image', { name: /^Elevation profile over 3\.00 kilo/ })).toBeTruthy();
  expect([...asked].sort()).toEqual([...new Set(asked)].sort());
  const before = asked.length;
  await pass(600_000);
  expect(asked).toHaveLength(before);
});

test('without a connection it is the climb by GPS, until there is one', async () => {
  answer(offline);
  await open();
  expectGps();
  expect(announced()).toBe(true);
  expect(screen.getByText(/Climbs and descents of 10 m or less are not counted/)).toBeTruthy();
  // Pauses of 2, 4, 8, 16, 32 and then 60 s, with one tile of each of the 4 at once.
  asked.length = 0;
  await pass(600_000);
  expect(asked.length).toBeGreaterThan(9);
  expect(asked.length).toBeLessThan(4 * 15);
  answer(recorded);
  await pass(61_000);
  expectGround();
  expect(announced()).toBe(false);
});

test('only what is missing is asked for again', async () => {
  let fail = true;
  answer(async (name) => (fail && name.includes('/2054/') ? offline() : recorded(name)));
  await open();
  expectGps();
  fail = false;
  asked.length = 0;
  await pass(10_000);
  expectGround();
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((name) => name.includes('/2054/'))).toBe(true);
});

test('a service that says nothing holds up the climb for two seconds', async () => {
  answer(() => new Promise(() => undefined));
  await open();
  expect(screen.getByText('Calculating…')).toBeTruthy();
  expect(screen.getByLabelText(/^Moving time/)).toBeTruthy();
  await pass(1000);
  expectGps();
  expect(announced()).toBe(true);
});

test('a tile that does not exist or is damaged is not asked for again', async () => {
  for (const wrong of [
    async () => new Response('', { status: 404 }),
    async () => new Response('<html>43.418, -89.745</html>'),
  ]) {
    answer(wrong);
    asked.length = 0;
    const { unmount } = await open();
    expectGps();
    expect(announced()).toBe(false);
    const before = asked.length;
    await pass(600_000);
    expect(asked).toHaveLength(before);
    expect(JSON.stringify(screen.toJSON())).not.toMatch(/43\.4/);
    await unmount();
  }
});

test('a service that is busy is asked again', async () => {
  answer(async () => new Response('', { status: 503 }));
  await open();
  expect(announced()).toBe(true);
  answer(recorded);
  await pass(10_000);
  expectGround();
});

test('a recording without altitudes has those of the ground', async () => {
  const bare = walk(0, STEPS + 1);
  answer(offline);
  await open(bare);
  expect(screen.getByText('This recording has no elevation data.')).toBeTruthy();
  expect(byGps()).toBe(false);
  expect(announced()).toBe(true);
  answer(recorded);
  await pass(10_000);
  expectGround();
});

test('nothing is asked for once the screen is left', async () => {
  answer(offline);
  const { unmount } = await open();
  await unmount();
  asked.length = 0;
  await pass(600_000);
  expect(asked).toEqual([]);
});

test('nothing is asked for in the background, and at once on return', async () => {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener as (state: AppStateStatus) => void);
    return { remove: () => listeners.delete(listener as never) } as never;
  });
  const change = (now: AppStateStatus) =>
    act(async () => {
      AppState.currentState = now;
      for (const listener of [...listeners]) listener(now);
    });
  answer(offline);
  await open();
  await change('background');
  await pass(10_000);
  asked.length = 0;
  await pass(600_000);
  expect(asked).toEqual([]);
  answer(recorded);
  await change('active');
  await pass(1000);
  expectGround();
});

test('a long way asks for four tiles at once, and one across a continent for none', async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  answer(async () => {
    await held;
    return new Response('', { status: 503 });
  });
  // 50 km, at 5 m/s.
  const { unmount } = await open(walk(0, 2001, 1, 5, 25), 10_000);
  await pass(5000);
  expect(asked).toHaveLength(4);
  expect(most).toBe(4);
  release();
  await unmount();
  asked.length = 0;
  await open(walk(0, 1001, 1, 400, 2000), 400_000, true);
  expect(asked).toEqual([]);
});
