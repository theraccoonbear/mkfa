import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import type { Fix, Recorder, RecorderState, Recording, Summary } from '../modules/recorder';
import { App } from '../src/App';
import { SUMMARY_VERSION } from '../src/history/summary';
import { T0, walk } from './walk';

const mockLines = new Map<string, unknown[]>();
jest.mock('@maplibre/maplibre-react-native', () => {
  const Stub = ({ children }: { children?: unknown }) => children ?? null;
  return {
    Camera: Stub,
    Layer: Stub,
    LogManager: { onLog: () => undefined },
    Map: Stub,
    NetworkManager: { setConnected: () => undefined },
    GeoJSONSource: ({ id, data }: { id: string; data: { coordinates: unknown[] } }) => {
      mockLines.set(id, data.coordinates);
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
  saveSummary: jest.fn(async (id: number, summary: Summary) => {
    const found = get(id);
    if (found) found.summary = summary;
  }),
  add: jest.fn(fail),
  remove: jest.fn(async (id: number) => {
    stored = stored.filter(({ recording }) => recording.id !== id);
  }),
} satisfies Recorder;

/** A recording of so many seconds at 10 m/s. */
const recorded = (id: number, seconds: number, summary?: Summary): Stored => ({
  recording: {
    id,
    startedAt: T0 + id * 86_400_000,
    endedAt: T0 + id * 86_400_000 + seconds * 1000,
    segments: [
      {
        id: 1,
        cause: 'START',
        startedAt: T0 + id * 86_400_000,
        endedAt: T0 + id * 86_400_000 + seconds * 1000,
      },
    ],
  },
  fixes: walk(0, seconds + 1),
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
    expect.stringMatching(/2026.*, 2\.00 kilometres, 3 minutes$/),
    expect.stringMatching(/2026.*, 0\.65 kilometres, 1 minute$/),
  ]);
  expect(screen.getByText('2.00 km')).toBeTruthy();
  expect(screen.getByText('0:03:20')).toBeTruthy();
  expect(stored.map(({ summary }) => summary?.version)).toEqual([SUMMARY_VERSION, SUMMARY_VERSION]);
});

test('reads no fixes when every summary is up to date', async () => {
  const summary = { version: SUMMARY_VERSION, distance: 12_340, duration: 3_600_000 };
  stored = [recorded(1, 5, summary)];
  await openList();
  expect(screen.getByText('12.34 km')).toBeTruthy();
  expect(mockRecorder.fixes).not.toHaveBeenCalled();
});

test('replaces a summary of another version', async () => {
  stored = [recorded(1, 65, { version: 'old', distance: 1, duration: 1 })];
  await openList();
  expect(screen.getByText('0.65 km')).toBeTruthy();
  expect(stored[0]?.summary?.version).toBe(SUMMARY_VERSION);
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
  expect(screen.getByLabelText('Duration 1 minute')).toBeTruthy();
  expect(await androidBack()).toBe(true);
  expect(rows()).toHaveLength(2);
  expect(await androidBack()).toBe(true);
  expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
  expect(await androidBack()).toBe(false);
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
  await androidBack();
  mockRecorder.finished.mockImplementationOnce(fail);
  await press('Recordings');
  expect(screen.getByText('The recordings cannot be read.')).toBeTruthy();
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
