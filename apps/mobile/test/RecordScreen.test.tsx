import { act, fireEvent, render, screen } from '@testing-library/react-native';
import geodesic from 'geographiclib-geodesic';
import type { Access, Fix, Recorder, RecorderState } from '../modules/recorder';
import { RecordScreen } from '../src/record/RecordScreen';
import { RecordScreen as WebRecordScreen } from '../src/record/RecordScreen.web';
import { recorder as webRecorder } from '../modules/recorder/src/recorder.web';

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

const T0 = Date.UTC(2026, 0, 1, 12);
const granted: Access = {
  location: 'precise',
  canAskAgain: true,
  hasReceiver: true,
  locationOn: true,
  notifications: true,
};
let access: Access;
let state: RecorderState;
let stored: Fix[];

/** Remembers like the native recorder, without a device. */
const mockRecorder: jest.Mocked<Recorder> = {
  available: true,
  access: jest.fn(async () => access),
  requestAccess: jest.fn(async () => access),
  openLocationSettings: jest.fn(async () => undefined),
  state: jest.fn(async () => state),
  start: jest.fn(async () => {
    state = {
      status: 'recording',
      recording: { id: 1, startedAt: T0, segments: [{ id: 1, startedAt: T0 }] },
    };
  }),
  pause: jest.fn(async () => {
    state = { ...state, status: 'paused' };
  }),
  resume: jest.fn(async () => {
    state = { ...state, status: 'recording' };
  }),
  stop: jest.fn(async () => {
    state = { status: 'idle' };
    return stored.length > 0 ? 1 : null;
  }),
  lastFinished: jest.fn(async () =>
    stored.length > 0
      ? { id: 1, startedAt: T0, endedAt: T0 + 60_000, segments: [{ id: 1, startedAt: T0 }] }
      : null,
  ),
  fixes: jest.fn(async (_, after) => stored.filter(({ id }) => id > after).slice(0, 10)),
};

/** A computed walk of 10 m a second in Devil's Lake State Park. */
const walk = (from: number, to: number, segment = 1): Fix[] =>
  Array.from({ length: to - from }, (_, i) => {
    const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, (from + i) * 10);
    if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib gave no point');
    return { id: from + i + 1, segment, time: T0 + (from + i) * 1000, lat: lat2, lon: lon2 };
  });

const tick = (ms = 1000) => act(() => jest.advanceTimersByTimeAsync(ms));
const press = async (label: string) => {
  await fireEvent.press(screen.getByText(label));
  await tick();
};
const show = async () => {
  await render(<RecordScreen />);
  await tick();
};

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.clearAllMocks();
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  mockLines.clear();
  access = granted;
  state = { status: 'idle' };
  stored = [];
});
afterEach(() => jest.useRealTimers());

test('records, pauses, resumes and stops', async () => {
  await show();
  await press('Start');
  expect(mockRecorder.start).toHaveBeenCalledTimes(1);
  expect(mockRecorder.requestAccess).not.toHaveBeenCalled();
  expect(screen.getByText(/^Waiting for the first position/)).toBeTruthy();

  stored = walk(0, 26);
  await tick();
  expect(screen.getByText('0.25 km')).toBeTruthy();
  expect(screen.queryByText(/^Waiting/)).toBeNull();

  await press('Pause');
  expect(screen.queryByText('Pause')).toBeNull();
  await press('Resume');
  await press('Stop');
  expect(screen.getByText('Start')).toBeTruthy();
  expect(screen.getByText('0.25 km')).toBeTruthy();
  expect(screen.getByText('0:01:00')).toBeTruthy();
});

test('a second tap does nothing', async () => {
  const twice = async (label: string) => {
    const { onClick } = screen.getByRole('button', { name: label }).props;
    await act(() => {
      for (let i = 0; i < 2; i++) onClick({ stopPropagation: () => undefined });
    });
    await tick();
    expect(screen.queryByText('The recorder does not answer.')).toBeNull();
  };
  await show();
  await twice('Start');
  await twice('Pause');
  await twice('Resume');
  stored = walk(0, 2);
  await twice('Stop');
  for (const action of ['start', 'pause', 'resume', 'stop'] as const) {
    expect(mockRecorder[action]).toHaveBeenCalledTimes(1);
  }
});

test('a gap is neither drawn nor counted', async () => {
  await show();
  await press('Start');
  stored = [...walk(0, 11), ...walk(60, 71), ...walk(71, 82, 2)];
  await tick();
  expect(screen.getByText('0.30 km')).toBeTruthy();
  const lines = [...mockLines].filter(([id]) => id.startsWith('track'));
  expect(lines.map(([, coordinates]) => coordinates.length)).toEqual([11, 11, 11]);
});

test('says why before the system asks, and what a refusal means', async () => {
  access = { ...granted, location: 'none' };
  await show();
  await press('Start');
  expect(screen.getByText(/mkfa needs your precise location/)).toBeTruthy();
  expect(mockRecorder.requestAccess).not.toHaveBeenCalled();
  await press('Continue');
  expect(mockRecorder.requestAccess).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/^Without access to your location/)).toBeTruthy();

  access = { ...access, location: 'approximate', canAskAgain: false };
  await press('Ask again');
  expect(screen.getByText(/^Only your approximate location/)).toBeTruthy();
  expect(screen.getByText('App settings')).toBeTruthy();
  expect(mockRecorder.start).not.toHaveBeenCalled();
});

test('location switched off leads to the settings', async () => {
  access = { ...granted, locationOn: false };
  await show();
  await press('Start');
  expect(screen.getByText(/^Location is switched off on this device/)).toBeTruthy();
  await press('Location settings');
  expect(mockRecorder.openLocationSettings).toHaveBeenCalledTimes(1);
  expect(mockRecorder.start).not.toHaveBeenCalled();
});

test('an interrupted recording says so and can be resumed', async () => {
  stored = walk(0, 11);
  state = {
    status: 'interrupted',
    recording: { id: 1, startedAt: T0, segments: [{ id: 1, startedAt: T0 }] },
  };
  await show();
  expect(screen.getByText(/^The recording was interrupted at /)).toBeTruthy();
  // The clock stands at the last fix.
  await tick(30_000);
  expect(screen.getByText('0:00:10')).toBeTruthy();
  await press('Resume');
  expect(mockRecorder.resume).toHaveBeenCalledTimes(1);
  expect(mockRecorder.start).not.toHaveBeenCalled();
});

test.each([
  ['locationOff', /^Location is switched off: nothing/],
  ['storage', /^The route cannot be saved/],
] as const)('a running recording that stores nothing says so: %s', async (problem, message) => {
  await show();
  await press('Start');
  state = { ...state, problem };
  await tick();
  expect(screen.getByText(message)).toBeTruthy();
});

test('a recording without a position is not kept', async () => {
  await show();
  await press('Start');
  await press('Stop');
  expect(screen.getByText('No position was received, so nothing was kept.')).toBeTruthy();
});

test('the last recording can be shown again', async () => {
  stored = walk(0, 11);
  await show();
  expect(screen.queryByText('0.10 km')).toBeNull();
  await press('Show last recording');
  expect(screen.getByText('0.10 km')).toBeTruthy();
});

test('a failing recorder is reported without its error', async () => {
  const log = jest.spyOn(console, 'error');
  await show();
  mockRecorder.state.mockRejectedValueOnce(new Error('at 43.418, -89.745'));
  await tick();
  expect(screen.getByText('The recorder does not answer.')).toBeTruthy();
  expect(log).not.toHaveBeenCalled();
});

test('the web build says that recording is not available', async () => {
  expect(webRecorder.available).toBe(false);
  await expect(webRecorder.start()).rejects.toThrow('not available');
  await render(<WebRecordScreen />);
  expect(screen.getByText(/^Recording is not available here/)).toBeTruthy();
});
