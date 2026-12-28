import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompassReading } from '@mkfa/core';
import { AppState, type AppStateStatus } from 'react-native';
import type { Access, Fix, Recorder, Recording, RecorderState, Summary } from '../modules/recorder';
import { RecordScreen } from '../src/record/RecordScreen';
import parcelsAt from '../../../server/test/land/recordings/wi-parcels.json';
import { ON_FOOT, travel } from '../../../packages/core/test/rides';
import { both, ride } from './ride';
import { T0, walk } from './walk';

/** West, south, east and north of each map that was fitted to a whole route. */
const mockFitted: number[][] = [];
const mockLines = new Map<string, unknown[]>();
jest.mock('@maplibre/maplibre-react-native', () => {
  const Stub = ({ children }: { children?: unknown }) => children ?? null;
  return {
    Camera: ({ initialViewState }: { initialViewState: { bounds?: number[] } }) => {
      // Only the first one counts, as in the library.
      jest.requireActual('react').useState(() => {
        if (initialViewState.bounds) mockFitted.push(initialViewState.bounds);
      });
      return null;
    },
    Images: () => null,
    Layer: Stub,
    LogManager: { onLog: () => undefined },
    Map: Stub,
    NetworkManager: { setConnected: () => undefined },
    GeoJSONSource: ({ id, data }: { id: string; data: { [key: string]: unknown[] } }) => {
      mockLines.set(id, data['coordinates'] ?? data['features'] ?? []);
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

const mockReadings = new Set<(reading: CompassReading) => void>();
jest.mock('../modules/compass', () => ({
  compass: {
    addListener: (_: string, listener: (reading: CompassReading) => void) => {
      mockReadings.add(listener);
      return { remove: () => mockReadings.delete(listener) };
    },
    // A made-up place where the needle points 30 degrees east of north.
    field: () => ({ declination: 30, horizontal: 18, total: 53 }),
  },
}));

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
      recording: { id: 1, startedAt: T0, segments: [{ id: 1, cause: 'START', startedAt: T0 }] },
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
  finished: jest.fn(async () => []),
  find: jest.fn(async (id): Promise<Recording> => ({
    id,
    startedAt: T0,
    endedAt: T0 + 60_000,
    segments: [{ id: 1, cause: 'START', startedAt: T0 }],
  })),
  fixes: jest.fn(async (_, after) => stored.filter(({ id }) => id > after).slice(0, 10)),
  events: jest.fn<Promise<null>, [number]>(async () => null),
  saveSummary: jest.fn<Promise<void>, [number, Summary]>(async () => undefined),
  add: jest.fn(),
  remove: jest.fn<Promise<void>, [number]>(async () => undefined),
};
const openRecordings = jest.fn();

const tick = (ms = 1000) => act(() => jest.advanceTimersByTimeAsync(ms));
const press = async (label: string) => {
  await fireEvent.press(screen.getByText(label));
  await tick();
};
const show = async () => {
  await render(<RecordScreen openRecordings={openRecordings} />);
  await tick();
};

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.clearAllMocks();
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  mockLines.clear();
  mockFitted.length = 0;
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

test('a jump far away is left out at once, and drawn when it proves to be true', async () => {
  const away = (fix: Fix) => ({ ...fix, lat: fix.lat + 0.1 });
  const last = () => (mockLines.get('last') as [number, number] | undefined)?.[1];
  await show();
  await press('Start');
  stored = [...walk(0, 101), ...walk(101, 106).map(away)];
  await tick();
  expect(screen.getByText('1.00 km')).toBeTruthy();
  expect(last()).toBe(stored[100]?.lat);
  stored = [...stored, ...walk(106, 301).map(away)];
  await tick();
  // 199 steps there, and nothing for the way between.
  expect(screen.getByText('2.99 km')).toBeTruthy();
  expect(last()).toBe(stored.at(-1)?.lat);
});

test('a route corrected later is drawn anew with the same number of points', async () => {
  await show();
  await press('Start');
  const fixes = walk(0, 61);
  const [wrong] = walk(60, 61).map((fix) => ({ ...fix, lat: fix.lat + 0.0002 }));
  stored = [...fixes.slice(0, 60), wrong as Fix];
  await tick();
  const before = mockLines.get('track-1-0-0');
  stored = walk(0, 121).map((fix, i) => (i === 60 ? (wrong as Fix) : fix));
  await tick();
  expect(mockLines.get('track-1-0-0')).not.toEqual(before);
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
    recording: { id: 1, startedAt: T0, segments: [{ id: 1, cause: 'START', startedAt: T0 }] },
  };
  await show();
  expect(screen.getByText(/^The recording was interrupted at /)).toBeTruthy();
  // The clock stands at the last fix.
  await tick(30_000);
  expect(screen.getByText('0:00:50')).toBeTruthy();
  await press('Resume');
  expect(mockRecorder.resume).toHaveBeenCalledTimes(1);
  expect(mockRecorder.start).not.toHaveBeenCalled();
});

test.each([
  ['locationOff', /^Location is switched off: nothing/],
  ['storage', /^The route cannot be saved/],
  ['denied', /^The browser no longer allows/],
  ['noPosition', /^No position is arriving/],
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

test('Stop keeps the numbers of the recording for the list', async () => {
  await show();
  await press('Start');
  stored = walk(0, 26);
  await press('Stop');
  expect(mockRecorder.saveSummary).toHaveBeenCalledTimes(1);
  const [id, summary] = mockRecorder.saveSummary.mock.calls[0] ?? [];
  expect(id).toBe(1);
  expect(summary?.distance).toBeCloseTo(250, 1);
  expect(summary?.duration).toBe(60_000);
});

describe('just after Stop', () => {
  const stopAfter = async (fixes: readonly Fix[]) => {
    const [startedAt = T0, endedAt = T0] = [fixes[0]?.time, fixes.at(-1)?.time];
    const segments = [{ id: 1, cause: 'START' as const, startedAt }];
    mockRecorder.fixes.mockImplementation(async (_, after) =>
      stored.filter(({ id }) => id > after),
    );
    mockRecorder.find.mockResolvedValue({ id: 1, startedAt, endedAt, segments });
    state = { status: 'recording', recording: { id: 1, startedAt, segments } };
    stored = [...fixes];
    await show();
    await tick(3000);
    // It is decided on the finished recording.
    expect(screen.queryByText(CARDS)).toBeNull();
    await press('Stop');
    await tick(3000);
    const { lat = NaN, lon = NaN } = fixes.at(-1) ?? {};
    return { lat, lon };
  };
  const CARDS =
    /too fast for walking|^Shown as recorded|^No reliable route|^On foot$|^As recorded$/;
  const number = (label: RegExp) =>
    Number(label.exec(screen.getByLabelText(label).props.accessibilityLabel)?.[1]);
  /** The map was fitted to all of it, up to here, as soon as it was fitted. */
  const reaches = ({ lat, lon }: { lat: number; lon: number }) => {
    const [west = NaN, south = NaN, east = NaN, north = NaN] = mockFitted[0] ?? [];
    expect([west <= lon, lon <= east, south <= lat, lat <= north]).toEqual(Array(4).fill(true));
  };

  test('a hike and the drive home are told apart', async () => {
    const before = JSON.stringify(both);
    const end = await stopAfter(both);
    expect(screen.getByText('On foot')).toBeTruthy();
    expect(screen.getByText(/^A part of this recording was too fast for walking\./)).toBeTruthy();
    // By how it was made: 15 minutes at 1.4 m/s, with a boundary within a minute, then 6 at 20 m/s.
    expect(Math.abs(number(/^Distance ([\d.]+) kilometres$/) - 1.26)).toBeLessThan(0.104);
    expect(Math.abs(number(/^Duration (\d+) minutes$/) - 15)).toBeLessThanOrEqual(1);
    const ridden = number(/^Not on foot: ([\d.]+) kilometres in \d+ minutes, as recorded$/);
    expect(Math.abs(ridden - 7.2)).toBeLessThan(1.2);
    expect(mockLines.get('rides')).toHaveLength(1);
    reaches(end);
    expect(JSON.stringify(stored)).toBe(before);
  });

  test('a drive has its whole way', async () => {
    const end = await stopAfter(ride(600));
    expect(screen.getByText('Shown as recorded.')).toBeTruthy();
    expect(screen.getByText('As recorded')).toBeTruthy();
    // 599 steps of 20 m.
    expect(screen.getByText('11.98 km')).toBeTruthy();
    expect(screen.getByText('0:09:59')).toBeTruthy();
    expect(mockLines.has('rides')).toBe(false);
    reaches(end);
  });

  test('without a reliable route it says so, and claims no ride', async () => {
    const bad = ON_FOOT.find(({ name }) => name === 'walk with bad positions all the way');
    const { fixes } = travel(bad ?? { legs: [] }, { seed: 9 });
    await stopAfter(fixes.map((fix, i) => ({ ...fix, id: i + 1 })));
    expect(screen.getByText('No reliable route could be worked out.')).toBeTruthy();
    expect(screen.queryByText(/too fast for walking/)).toBeNull();
  });

  test('of a walk nothing more is said, and the next recording begins anew', async () => {
    await stopAfter(walk(0, 121));
    expect(screen.getByText('1.20 km')).toBeTruthy();
    expect(screen.queryByText(CARDS)).toBeNull();
    stored = [];
    mockRecorder.start.mockImplementationOnce(async () => {
      const segments = [{ id: 2, cause: 'START' as const, startedAt: T0 }];
      state = { status: 'recording', recording: { id: 2, startedAt: T0, segments } };
    });
    await press('Start');
    expect(screen.queryByText('1.20 km')).toBeNull();
  });
});

test('a summary that cannot be saved does not disturb the recorder', async () => {
  mockRecorder.saveSummary.mockRejectedValueOnce(new Error('disk full'));
  await show();
  await press('Start');
  stored = walk(0, 26);
  await press('Stop');
  expect(screen.queryByText('The recorder does not answer.')).toBeNull();
  expect(screen.getByText('0.25 km')).toBeTruthy();
});

test('the recordings are one tap away, also while recording', async () => {
  await show();
  await press('Start');
  stored = walk(0, 11);
  await press('Recordings');
  expect(openRecordings).toHaveBeenCalledTimes(1);
  expect(screen.getByText('0.10 km')).toBeTruthy();
  await press('Stop');
  // A finished recording can be deleted there, so it does not stay on this screen.
  await press('Recordings');
  expect(openRecordings).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('0.10 km')).toBeNull();
});

test('a damaged file with earlier recordings is told of until the notice is hidden', async () => {
  await show();
  const notice = () => screen.queryByText(/could not be opened.*not deleted: it is kept/);
  expect(notice()).toBeNull();
  await press('Start');
  state = { ...state, damagedFiles: 1 };
  await tick();
  expect(notice()).toBeTruthy();
  expect(screen.getByText('Pause')).toBeTruthy();
  await press('Hide the notice');
  expect(notice()).toBeNull();
  // Another one is news again.
  state = { ...state, damagedFiles: 2 };
  await tick();
  expect(notice()).toBeTruthy();
});

test('a failing recorder is reported without its error', async () => {
  const log = jest.spyOn(console, 'error');
  await show();
  mockRecorder.state.mockRejectedValueOnce(new Error('at 43.418, -89.745'));
  await tick();
  expect(screen.getByText('The recorder does not answer.')).toBeTruthy();
  expect(log).not.toHaveBeenCalled();
});

test('says so where nothing can be recorded', async () => {
  jest.replaceProperty(mockRecorder, 'available', false);
  await render(<RecordScreen openRecordings={openRecordings} />);
  expect(screen.getByText(/^Recording is not available here/)).toBeTruthy();
  jest.restoreAllMocks();
});

test('the parcel is drawn under the route and named, once that is switched on', async () => {
  const fetcher = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const form = String(init?.body);
    const found = parcelsAt.find(
      ({ url, form: asked }) =>
        url === String(input) &&
        (!url.endsWith('/query') ||
          (asked.includes(encodeURIComponent('-89.72,')) && asked.includes('returnGeometry=true'))),
    );
    if (!found) throw new TypeError(`Network request failed: ${form}`);
    return new Response(JSON.stringify(found.response));
  });
  const asked = () => fetcher.mock.calls.filter(([url]) => String(url).includes('arcgis')).length;
  await show();
  await press('Start');
  stored = walk(0, 3).map((fix) => ({ ...fix, lat: 43.413, lon: -89.72, accuracy: 5 }));
  await tick();
  expect(mockLines.get('parcels')).toEqual([]);
  await press('Show whose land I am on');
  expect(asked()).toBe(0);
  await press('Show owners');
  await tick();
  // By GeographicLib 26.5 m from the southern boundary, as in web-test/record.ts.
  expect(screen.getByText('WIS DEPT NATL RESOURCES, boundary in 20 m')).toBeTruthy();
  expect(mockLines.get('parcels')).toHaveLength(1);
  // Layers lie on top of those that were there before.
  expect([...mockLines.keys()][0]).toBe('parcels');
  const once = asked();
  await tick(60_000);
  expect(asked()).toBe(once);
});

test('leads to the map where there is one', async () => {
  const openMap = jest.fn();
  await render(<RecordScreen openRecordings={openRecordings} openMap={openMap} />);
  await tick();
  await press('Map');
  expect(openMap).toHaveBeenCalledTimes(1);
});

test('what another tab records can be watched but not stopped', async () => {
  stored = walk(0, 26);
  state = {
    status: 'recording',
    recording: { id: 1, startedAt: T0, segments: [{ id: 1, cause: 'START', startedAt: T0 }] },
    elsewhere: true,
  };
  await show();
  expect(screen.getByText(/^Another tab or window/)).toBeTruthy();
  expect(screen.getByText('0.25 km')).toBeTruthy();
  for (const label of ['Start', 'Pause', 'Resume', 'Stop']) {
    expect(screen.queryByText(label)).toBeNull();
  }
});

test.each([
  [99, undefined],
  [850.4, /accurate to about 850 m,/],
  [1430, /accurate to about 1\.4 km,/],
])('a position accurate to %s m is kept, with a warning if it is rough', async (accuracy, text) => {
  await show();
  await press('Start');
  stored = walk(0, 3).map((fix) => ({ ...fix, accuracy }));
  await tick();
  if (text) expect(screen.getByText(text)).toBeTruthy();
  else expect(screen.queryByText(/accurate to about/)).toBeNull();
  expect(screen.getByText('Stop')).toBeTruthy();
});

describe('which way the phone faces', () => {
  const HINT = /^Compass not reliable/;
  /** Flat, with its top to magnetic north. */
  const compass = (more: Partial<CompassReading> = {}) =>
    act(() => {
      const reading = { time: Date.now(), x: 0, y: 0, z: 0, w: 1, accuracy: 0.1, status: 3 };
      mockReadings.forEach((listen) => listen({ ...reading, strength: 53, screen: 0, ...more }));
    });
  const cone = () => mockLines.get('facing') ?? [];
  let turnApp: (state: AppStateStatus) => void;

  beforeEach(async () => {
    AppState.currentState = 'active';
    const listeners = new Set<(state: AppStateStatus) => void>();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) } as never;
    });
    turnApp = (next) => {
      AppState.currentState = next;
      listeners.forEach((listener) => listener(next));
    };
  });
  /** A recording to which positions come. */
  const record = async () => {
    await show();
    await press('Start');
    stored = walk(0, 11);
    await tick();
    stored = walk(0, 12);
    await tick();
  };

  test('is a cone and a word, by true north', async () => {
    await record();
    expect(screen.queryByText(/^Facing/)).toBeNull();
    expect(cone()).toEqual([]);
    await compass();
    expect(screen.getByText('Facing north-east')).toBeTruthy();
    const [ring] = cone() as [number, number][][];
    const last = stored.at(-1);
    expect(ring?.[0]).toEqual([last?.lon, last?.lat]);
  });

  test('is asked for only while positions come', async () => {
    await show();
    expect(mockReadings.size).toBe(0);
    await press('Start');
    stored = walk(0, 11);
    await tick();
    // The first position can be an old one.
    expect(mockReadings.size).toBe(0);
    stored = walk(0, 12);
    await tick();
    expect(mockReadings.size).toBe(1);
    await compass();
    await tick(16_000);
    expect(mockReadings.size).toBe(0);
    expect(screen.queryByText(/^Facing/)).toBeNull();
    expect(cone()).toEqual([]);
    stored = walk(0, 13);
    await tick();
    expect(mockReadings.size).toBe(1);
    await press('Pause');
    expect(mockReadings.size).toBe(0);
  });

  test('is not asked for in the background or on another screen', async () => {
    await record();
    expect(mockReadings.size).toBe(1);
    await act(() => turnApp('background'));
    expect(mockReadings.size).toBe(0);
    await act(() => turnApp('active'));
    expect(mockReadings.size).toBe(1);
    await screen.unmount();
    expect(mockReadings.size).toBe(0);
  });

  test('is not shown by a compass that is not reliable, which is said after a while', async () => {
    await record();
    await compass();
    await compass({ status: 1 });
    expect(screen.queryByText(/^Facing/)).toBeNull();
    expect(cone()).toEqual([]);
    expect(screen.queryByText(HINT)).toBeNull();
    await tick(3000);
    expect(screen.getByText(HINT)).toBeTruthy();
    await compass();
    expect(screen.queryByText(HINT)).toBeNull();
    expect(screen.getByText('Facing north-east')).toBeTruthy();
    // A magnet beside the phone, which the phone itself does not notice.
    await tick();
    await compass({ strength: 200 });
    expect(screen.queryByText(/^Facing/)).toBeNull();
  });
});
