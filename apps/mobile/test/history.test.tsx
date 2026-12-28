import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import type { Fix, Recorder, RecorderState, Recording, Summary } from '../modules/recorder';
import { App } from '../src/App';
import { currentVersion } from '../src/history/summary';
import { STEP, T0, walk } from './walk';

const mockLines = new Map<string, unknown[]>();
jest.mock('@maplibre/maplibre-react-native', () => {
  const Stub = ({ children }: { children?: unknown }) => children ?? null;
  return {
    Camera: Stub,
    Images: () => null,
    Layer: Stub,
    LogManager: { onLog: () => undefined },
    Map: Stub,
    NetworkManager: { setConnected: () => undefined },
    GeoJSONSource: ({ id, data }: { id: string; data: { coordinates?: unknown[] } }) => {
      // The recorder under the screen has a map too, with sources that are empty.
      const { coordinates = [] } = data;
      if (coordinates.length > 0) mockLines.set(id, coordinates);
      return null;
    },
  };
});
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../modules/recorder', () => ({
  get recorder() {
    return mockRecorder;
  },
}));

interface Stored {
  readonly recording: Recording;
  readonly fixes: readonly Fix[];
  summary?: Summary;
}
let stored: Stored[];
let state: RecorderState;
let available: boolean;
const get = (id: number) => stored.find(({ recording }) => recording.id === id);
const fail = () => Promise.reject(new Error('at 43.418, -89.745'));

const mockRecorder = {
  get available() {
    return available;
  },
  access: jest.fn(fail),
  requestAccess: jest.fn(fail),
  openLocationSettings: jest.fn(fail),
  state: jest.fn(async () => state),
  start: jest.fn(fail),
  pause: jest.fn(fail),
  resume: jest.fn(fail),
  stop: jest.fn(fail),
  finished: jest.fn(async () =>
    stored.map(({ recording: { id, startedAt, endedAt = 0 }, summary }) => ({
      id,
      startedAt,
      endedAt,
      ...(summary && { summary }),
    })),
  ),
  find: jest.fn(async (id: number) => get(id)?.recording ?? null),
  fixes: jest.fn(
    async (id: number, after: number) => get(id)?.fixes.filter((fix) => fix.id > after) ?? [],
  ),
  events: jest.fn(async () => null),
  saveSummary: jest.fn(async (id: number, summary: Summary) => {
    const found = get(id);
    if (found) found.summary = summary;
  }),
  add: jest.fn(fail),
  remove: jest.fn(async (id: number) => {
    stored = stored.filter(({ recording }) => recording.id !== id);
  }),
} satisfies Recorder;

/** A recording of so many steps of 10 m, each 5 s. */
const recorded = (id: number, steps: number, summary?: Summary): Stored => ({
  recording: {
    id,
    startedAt: T0 + id * 86_400_000,
    endedAt: T0 + id * 86_400_000 + steps * STEP * 1000,
    segments: [
      {
        id: 1,
        cause: 'START',
        startedAt: T0 + id * 86_400_000,
        endedAt: T0 + id * 86_400_000 + steps * STEP * 1000,
      },
    ],
  },
  fixes: walk(0, steps + 1),
  ...(summary && { summary }),
});

const tick = () => act(() => jest.advanceTimersByTimeAsync(1000));
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await tick();
};
let backPressed: () => boolean;
const androidBack = async () => {
  let handled = false;
  await act(async () => {
    handled = backPressed();
  });
  await tick();
  return handled;
};
const openList = async () => {
  await render(<App />);
  await tick();
  await press('Recordings');
};
const rows = () => screen.queryAllByRole('button', { name: /kilometres|not calculated/ });

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.clearAllMocks();
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  mockLines.clear();
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
    backPressed = () => (handler as () => boolean)();
    return { remove: () => undefined };
  });
  available = true;
  state = { status: 'idle' };
  stored = [recorded(2, 200), recorded(1, 65)];
});
afterEach(() => jest.useRealTimers());

test('lists the recordings in the order of the store, and calculates what is missing', async () => {
  await openList();
  expect(rows().map((row) => row.props.accessibilityLabel)).toEqual([
    expect.stringMatching(/2026.*, 2\.00 kilometres, 16 minutes$/),
    expect.stringMatching(/2026.*, 0\.65 kilometres, 5 minutes$/),
  ]);
  expect(screen.getByText('2.00 km')).toBeTruthy();
  expect(screen.getByText('0:16:40')).toBeTruthy();
  expect(stored.map(({ summary }) => summary?.version)).toEqual([
    currentVersion(),
    currentVersion(),
  ]);
});

test('says that earlier recordings are in a damaged file which is kept', async () => {
  await openList();
  expect(screen.queryByText(/could not be opened/)).toBeNull();
  await press('Back');
  state = { status: 'idle', damagedFiles: 1 };
  await press('Recordings');
  expect(screen.getByText(/^Earlier recordings could not be opened/)).toBeTruthy();
  expect(rows()).toHaveLength(2);
});

test('reads no fixes when every summary is up to date', async () => {
  const summary = { version: currentVersion(), distance: 12_340, duration: 3_600_000 };
  stored = [recorded(1, 5, summary)];
  await openList();
  expect(screen.getByText('12.34 km')).toBeTruthy();
  expect(mockRecorder.fixes).not.toHaveBeenCalled();
});

test('replaces a summary of another version', async () => {
  stored = [recorded(1, 65, { version: 'old', distance: 1, duration: 1 })];
  await openList();
  expect(screen.getByText('0.65 km')).toBeTruthy();
  expect(stored[0]?.summary?.version).toBe(currentVersion());
});

test('a number from before the judgement is replaced', async () => {
  const found = recorded(1, 65);
  const fixes = found.fixes.map((fix) => (fix.id === 30 ? { ...fix, lat: fix.lat + 0.02 } : fix));
  // The version of the last release without it.
  const summary = { version: '1:11966.369:196000', distance: 5050, duration: 325_000 };
  stored = [{ ...found, fixes, summary }];
  await openList();
  expect(screen.getByText('0.65 km')).toBeTruthy();
  expect(stored[0]?.summary?.distance).toBeCloseTo(650, 1);
});

test('a switch shows the points as received', async () => {
  const found = recorded(1, 65);
  const jump = (fix: Fix) => ({ ...fix, lat: fix.lat + 0.02 });
  const repeated = (fix: Fix) => ({ ...fix, time: fix.time - STEP * 1000 });
  const fixes = found.fixes.map((fix) =>
    fix.id === 30 ? jump(fix) : fix.id === 40 ? repeated(fix) : fix,
  );
  stored = [{ ...found, fixes }];
  await openList();
  await press(/0\.65 kilometres/);
  expect(screen.getByText('2 of 66 points corrected')).toBeTruthy();
  expect(mockLines.get('track-1-0-0')).toHaveLength(65);
  expect(mockLines.has('moved')).toBe(false);
  const received = fixes.filter((fix) => fix.id !== 40).map(({ lat, lon }) => [lon, lat]);
  expect(mockLines.get('track-1-0-0')).not.toEqual(received);

  const toggle = async (on: boolean) => {
    await fireEvent(
      screen.getByRole('switch', { name: 'Show the points as received' }),
      'valueChange',
      on,
    );
    await tick();
  };
  await toggle(true);
  expect(mockLines.get('track-1-0-0')).toEqual(received);
  expect(mockLines.get('moved')).toEqual([[fixes[29]?.lon, fixes[29]?.lat]]);
  expect(mockLines.get('leftOut')).toHaveLength(1);
  // There and back: 2 × 2,222 m more.
  expect(screen.getByText(/^5\.0\d km: × 1 left out, ◆ 1 moved$/)).toBeTruthy();
  // The numbers stay those of the judged route.
  expect(screen.getByLabelText('Distance 0.65 kilometres')).toBeTruthy();
  await toggle(false);
  expect(mockLines.get('track-1-0-0')).not.toEqual(received);
});

test('a drive is listed and drawn as it was received', async () => {
  // 300 s at 20 m/s, a fix every 5 s.
  const drive = walk(0, 61, 1, STEP, 20 * STEP).map((fix) => ({ ...fix, speed: 20 }));
  stored = [{ ...recorded(1, 60), fixes: drive }];
  const before = JSON.stringify(drive);
  await openList();
  await press(/6\.00 kilometres, 5 minutes, not on foot$/);
  expect(mockLines.get('track-1-0-0')).toEqual(drive.map(({ lat, lon }) => [lon, lat]));
  expect(mockLines.has('leftOut')).toBe(false);
  expect(screen.queryByRole('switch', { name: 'Show the points as received' })).toBeNull();
  expect(screen.getByLabelText('Distance 6.00 kilometres')).toBeTruthy();
  expect(JSON.stringify(stored[0]?.fixes)).toBe(before);
});

test('nothing about corrections where there are none, but the switch', async () => {
  await openList();
  await press(/0\.65 kilometres/);
  expect(screen.getByRole('switch', { name: 'Show the points as received' })).toBeTruthy();
  expect(screen.getByText('The line is smoothed')).toBeTruthy();
  expect(screen.queryByText(/corrected/)).toBeNull();
});

test('a recording that cannot be read does not hold up the others', async () => {
  const log = jest.spyOn(console, 'error');
  mockRecorder.fixes.mockImplementationOnce(fail);
  await openList();
  expect(screen.getByText('Calculating…')).toBeTruthy();
  expect(screen.getByText('0.65 km')).toBeTruthy();
  expect(log).not.toHaveBeenCalled();
});

test('opens a recording on the map; back leads to the list and to the recorder', async () => {
  await openList();
  await press(/0\.65 kilometres/);
  expect(mockLines.get('track-1-0-0')).toHaveLength(66);
  expect(screen.getByLabelText('Distance 0.65 kilometres')).toBeTruthy();
  expect(screen.getByLabelText('Duration 5 minutes')).toBeTruthy();
  expect(await androidBack()).toBe(true);
  expect(rows()).toHaveLength(2);
  expect(await androidBack()).toBe(true);
  expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
  expect(await androidBack()).toBe(false);
});

test('the screen about the app opens from the list, and back leads there', async () => {
  await openList();
  await press('About mkfa');
  expect(screen.getByText('Mapper with Key Facilitated Ablation')).toBeTruthy();
  expect(await androidBack()).toBe(true);
  expect(rows()).toHaveLength(2);
});

test('deletes a recording only after a question', async () => {
  await openList();
  await press(/0\.65 kilometres/);
  await press('Delete recording');
  expect(screen.getByText(/^Delete this recording/)).toBeTruthy();
  await press('Keep');
  expect(mockRecorder.remove).not.toHaveBeenCalled();
  await press('Delete recording');
  await press('Delete');
  expect(mockRecorder.remove).toHaveBeenCalledWith(1);
  expect(rows()).toHaveLength(1);
  expect(screen.queryByText('0.65 km')).toBeNull();
});

test('says when a recording could not be deleted', async () => {
  await openList();
  await press(/0\.65 kilometres/);
  mockRecorder.remove.mockImplementationOnce(fail);
  await press('Delete recording');
  await press('Delete');
  expect(screen.getByText('The recording could not be deleted.')).toBeTruthy();
});

test('a running recording is mentioned and leads back to the recorder', async () => {
  state = {
    status: 'recording',
    recording: { id: 3, startedAt: T0, segments: [{ id: 1, cause: 'START', startedAt: T0 }] },
  };
  await openList();
  expect(rows()).toHaveLength(2);
  await press('Show it');
  expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
});

test('the recorder keeps following under the list, hidden from screen readers', async () => {
  await openList();
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  mockRecorder.state.mockClear();
  await tick();
  expect(mockRecorder.state).toHaveBeenCalled();
});

test('an empty list and a failing one say so', async () => {
  stored = [];
  await openList();
  expect(screen.getByText('There are no recordings yet.')).toBeTruthy();
  expect(screen.getByTestId('empty-recordings', { includeHiddenElements: true })).toBeTruthy();
  await androidBack();
  mockRecorder.finished.mockImplementationOnce(fail);
  await press('Recordings');
  expect(screen.getByText('The recordings cannot be read.')).toBeTruthy();
  // What a report of it needs can still be reached.
  expect(screen.getByRole('button', { name: 'About mkfa' })).toBeTruthy();
});

test('where nothing can be recorded, made-up recordings are shown as examples', async () => {
  available = false;
  await openList();
  expect(screen.getByText(/^Examples: these recordings are made up/)).toBeTruthy();
  expect(rows()).toHaveLength(3);
  const [first] = rows();
  if (!first) throw new Error('no row');
  expect(within(first).getByText('1:24:00')).toBeTruthy();
  await fireEvent.press(first);
  await tick();
  expect(screen.getByText(/^Examples: these recordings are made up/)).toBeTruthy();
  await press('Delete recording');
  await press('Delete');
  expect(rows()).toHaveLength(2);
  expect(mockRecorder.remove).not.toHaveBeenCalled();
});
