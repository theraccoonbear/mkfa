import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Fix, Recorder, Recording, RecorderState } from '../modules/recorder';
import { choose } from '../src/history/choice';
import { follow, stopFollowing } from '../src/follow/followed';
import { RecordingScreen } from '../src/history/RecordingScreen';
import { RecordScreen } from '../src/record/RecordScreen';
import { setUnits } from '../src/units';
import { both, ride } from './ride';
import { T0, walk } from './walk';

const mockData = new Map<string, { coordinates?: unknown[] }>();
let mockMove = () => {};
jest.mock('@maplibre/maplibre-react-native', () => {
  const Stub = ({ children }: { children?: unknown }) => children ?? null;
  const Map = ({ children, onRegionWillChange }: { [key: string]: unknown }) => {
    mockMove = () =>
      (onRegionWillChange as jest.Mock)({ nativeEvent: { userInteraction: true } }) as undefined;
    return children;
  };
  return {
    Camera: Stub,
    Images: () => null,
    Layer: Stub,
    LogManager: { onLog: () => undefined },
    Map,
    NetworkManager: { setConnected: () => undefined },
    GeoJSONSource: ({ id, data }: { id: string; data: { coordinates?: unknown[] } }) => {
      mockData.set(id, data);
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
const mockSettings = new Map<string, string>();
jest.mock('../src/setting', () => ({
  readSetting: (name: string) => mockSettings.get(name),
  writeSetting: (name: string, value: string) => void mockSettings.set(name, value),
}));

const DAY = 86_400_000;
/** One kilometre, recorded the day before. */
const ROUTE: Recording = {
  id: 7,
  startedAt: T0 - DAY,
  endedAt: T0 - DAY + 500_000,
  segments: [{ id: 1, cause: 'START', startedAt: T0 - DAY }],
};
const CURRENT: Recording = {
  id: 8,
  startedAt: T0,
  segments: [{ id: 2, cause: 'START', startedAt: T0 }],
};
let recordings: Recording[];
let state: RecorderState;
let walked: Fix[];
const dayBefore = (fixes: readonly Fix[]) => fixes.map((fix) => ({ ...fix, time: fix.time - DAY }));
const straight = dayBefore(walk(0, 101));
let routeFixes = straight;
const mockRecorder = {
  available: true,
  access: async () => ({
    ...{ location: 'precise', canAskAgain: true, hasReceiver: true },
    ...{ locationOn: true, notifications: true },
  }),
  state: async () => state,
  start: jest.fn(async () => {
    state = { status: 'recording', recording: CURRENT };
  }),
  stop: jest.fn(async () => {
    state = { status: 'idle' };
    recordings = [...recordings, { ...CURRENT, endedAt: T0 + 600_000 }];
    return CURRENT.id;
  }),
  find: async (id: number) => recordings.find((one) => one.id === id) ?? null,
  fixes: async (id: number, after: number) =>
    (id === ROUTE.id ? routeFixes : walked).filter((fix) => fix.id > after),
  saveSummary: async () => undefined,
} as unknown as Recorder;

const tick = (ms = 1000) => act(() => jest.advanceTimersByTimeAsync(ms));
const press = async (label: string) => {
  await fireEvent.press(screen.getByText(label));
  await tick();
};
const show = async () => {
  await render(<RecordScreen openRecordings={() => undefined} />);
  await tick();
};
/** Metres to the side of the walk. */
const aside = (fixes: Fix[], metres: (i: number) => number) =>
  fixes.map((fix, i) => ({ ...fix, lat: fix.lat + metres(i) / 111_000 }));

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  mockData.clear();
  recordings = [ROUTE];
  state = { status: 'recording', recording: CURRENT };
  walked = [];
  routeFixes = straight;
  choose(ROUTE, undefined);
});
afterEach(() => jest.useRealTimers());

test('after the end of the app a recording still follows its route', async () => {
  mockSettings.set('followed-route', `7 ${ROUTE.startedAt}`);
  walked = walk(0, 41);
  await show();
  expect(screen.getByText('0.60 km left')).toBeTruthy();
  expect(screen.getByLabelText('0.60 kilometres left')).toBeTruthy();
});

test('a route is chosen, followed and ends with the recording', async () => {
  stopFollowing();
  state = { status: 'idle' };
  await render(
    <RecordingScreen source={mockRecorder} id={7} follow={follow} back={() => undefined} />,
  );
  await tick();
  await press('Follow this route');
  await screen.unmount();

  await show();
  expect(screen.getByText('Route of 1.00 km')).toBeTruthy();
  expect(mockData.get('followed')?.coordinates).toHaveLength(1);
  await press('Start');
  walked = walk(0, 31);
  await tick();
  expect(screen.getByText('0.70 km left')).toBeTruthy();
  // It lies under the recording, and over the parcels.
  expect([...mockData.keys()].filter((id) => !id.startsWith('track-7'))).toEqual(
    expect.arrayContaining(['parcels', 'followed', 'last']),
  );
  walked = walk(0, 101);
  await tick();
  expect(screen.getByText('0.00 km left')).toBeTruthy();
  await press('Stop');
  expect(screen.queryByText('Stop following')).toBeNull();
  expect(mockSettings.get('followed-route')).toBe('');
  expect(mockData.get('followed')?.coordinates).toEqual([]);
});

test('against its direction it is the way to the start', async () => {
  follow(ROUTE);
  walked = walk(0, 61).map((fix, i, { length }) => ({
    ...fix,
    ...{
      lat: (routeFixes[length + 39 - i] as Fix).lat,
      lon: (routeFixes[length + 39 - i] as Fix).lon,
    },
  }));
  await show();
  expect(screen.getByText('0.40 km to the start')).toBeTruthy();
});

test('off the route its distance is said in the same line, in the units chosen', async () => {
  follow(ROUTE);
  // At 2 m/s 400 m to the side, from the middle on.
  walked = aside(walk(0, 91), (i) => Math.max(0, i - 50) * 5);
  await show();
  const [line] = screen.getAllByText(/^\d+ m from the route$/);
  expect(Number(/\d+/.exec(String(line?.props['children']))?.[0])).toBeGreaterThan(100);
  await act(() => setUnits('mi'));
  expect(screen.getByText(/^\d+ ft from the route$/)).toBeTruthy();
  await act(() => setUnits('km'));
});

test('one tap ends it, and the recording goes on', async () => {
  follow(ROUTE);
  walked = walk(0, 11);
  await show();
  await press('Stop following');
  expect(screen.queryByText(/left$/)).toBeNull();
  expect(screen.getByText('Pause')).toBeTruthy();
  expect(mockSettings.get('followed-route')).toBe('');
});

test.each([
  ['was deleted', []],
  ['gave its id to another one', [{ ...ROUTE, startedAt: ROUTE.startedAt + 1 }]],
])('nothing is followed when the recording %s', async (_, left) => {
  follow(ROUTE);
  recordings = left;
  await show();
  expect(screen.queryByText('Stop following')).toBeNull();
  expect(screen.queryByText('Reading the route…')).toBeNull();
});

describe('of a recording that was not all on foot', () => {
  const open = async () => {
    await render(
      <RecordingScreen source={mockRecorder} id={7} follow={follow} back={() => undefined} />,
    );
    await tick(3000);
    expect(screen.getByText('Delete recording')).toBeTruthy();
  };
  const offered = () => screen.queryAllByText(/^Follow /).length;
  const REFUSED = /^That route is not followed: its recording is shown as recorded/;

  test('only what was on foot is followed', async () => {
    stopFollowing();
    state = { status: 'idle' };
    routeFixes = dayBefore(both);
    await open();
    expect(screen.queryByText('Follow this route')).toBeNull();
    await press('Follow the part on foot');
    await screen.unmount();
    await show();
    await tick(3000);
    const [line] = screen.getAllByText(/^Route of [\d.]+ km$/);
    const length = Number(/[\d.]+/.exec(String(line?.props['children']))?.[0]);
    // 15 minutes at 1.4 m/s, and a boundary within a minute of that.
    expect(Math.abs(length - 1.26)).toBeLessThanOrEqual(0.084 + 0.02);
    expect(mockData.get('followed')?.coordinates).toHaveLength(1);
  });

  test('a drive is not offered', async () => {
    routeFixes = dayBefore(ride(600));
    await open();
    expect(offered()).toBe(0);
  });

  test('a drive that was chosen before is not followed, and it says so', async () => {
    routeFixes = dayBefore(ride(600));
    follow(ROUTE);
    await show();
    expect(screen.getByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText('Stop following')).toBeNull();
    expect(mockSettings.get('followed-route')).toBe('');
  });

  test('what the user says of it counts at once', async () => {
    follow(ROUTE);
    await show();
    expect(screen.getByText('Stop following')).toBeTruthy();
    await screen.unmount();
    await open();
    expect(offered()).toBe(1);
    await press('Show as recorded');
    expect(offered()).toBe(0);
    await screen.unmount();
    await show();
    expect(screen.getByText(REFUSED)).toBeTruthy();
    await screen.unmount();
    await open();
    await press('Undo this choice');
    await press('Follow this route');
    await screen.unmount();
    await show();
    expect(screen.queryByText(REFUSED)).toBeNull();
    expect(screen.getByText('Stop following')).toBeTruthy();
  });
});

test('nothing can be followed where nothing can be recorded', async () => {
  await render(<RecordingScreen source={mockRecorder} id={7} back={() => undefined} />);
  await tick();
  expect(screen.getByText('Delete recording')).toBeTruthy();
  expect(screen.queryByText('Follow this route')).toBeNull();
});

test('moved by hand, the map comes back to the position by a button', async () => {
  stopFollowing();
  walked = walk(0, 11);
  await show();
  expect(screen.queryByText('My position')).toBeNull();
  await act(() => mockMove());
  await press('My position');
  expect(screen.queryByText('My position')).toBeNull();
});
