import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Fix, Recording, RecorderEvent } from '../modules/recorder';
import { createExamples } from '../src/history/examples';
import { RecordingScreen } from '../src/history/RecordingScreen';
import { setUnits } from '../src/units';
import { T0, walk } from './walk';

let mockRings: [number, number][] = [];
let mockLines: [number, number][][] = [];
jest.mock('@maplibre/maplibre-react-native', () => {
  const Stub = ({ children }: { children?: unknown }) => children ?? null;
  return {
    Camera: Stub,
    GeoJSONSource: ({ id, data }: { id: string; data: { coordinates: never[] } }) => {
      if (id === 'gapEnds') mockRings = data.coordinates;
      if (id.startsWith('track')) mockLines.push(data.coordinates);
      return null;
    },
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

/** The clock of the phone is 40 minutes ahead of that of the satellites. */
const AHEAD = 40 * 60_000;
const at = (seconds: number) => T0 + seconds * 1000;
/** A fix every second at 2 m/s, with ids that go on. */
const fixes = (...parts: (readonly [from: number, to: number, segment?: number])[]): Fix[] =>
  parts
    .flatMap(([from, to, segment = 1]) => walk(from, to + 1, segment, 1, 2))
    .map((fix, i) => ({ ...fix, id: i + 1 }));
const one = (seconds: number): Recording => ({
  id: 1,
  startedAt: at(0),
  endedAt: at(seconds),
  segments: [{ id: 1, cause: 'START', startedAt: at(0), endedAt: at(seconds) }],
});

type Noted = readonly [seconds: number, kind: string, value?: object, segment?: number];
const events = (...list: Noted[]): RecorderEvent[] =>
  list.map(([seconds, kind, value = {}, segment = 1], i) => ({
    id: i + 1,
    segment,
    time: at(seconds) + AHEAD,
    kind,
    value: { ...value },
  }));
const awake = { powerSave: false, locationMode: 'noChange', screenOn: true };
const good = { visible: 20, used: 12, age: 300 };
/** What the recorder notes about a gap from one second to another. */
const gap = (from: number, to: number, more: object = {}, during: Noted[] = []) =>
  events(
    ...during.filter(([seconds]) => seconds <= from + 5),
    [
      from + 5,
      'noFix',
      { lastFix: at(from), length: 5000, power: awake, satellites: good, ...more },
    ],
    ...during.filter(([seconds]) => seconds > from + 5),
    [
      to,
      'fixesBack',
      { lastFix: at(from), length: (to - from) * 1000, power: awake, satellites: good },
    ],
  );

async function open(
  recording: Recording,
  received: readonly Fix[],
  noted: () => Promise<RecorderEvent[] | null> = async () => null,
) {
  mockRings = [];
  mockLines = [];
  const source = {
    ...createExamples(),
    find: async () => recording,
    fixes: async (_: number, after: number) => received.filter(({ id }) => id > after),
    events: noted,
  };
  await render(<RecordingScreen source={source} id={1} back={() => undefined} />);
  await act(() => jest.advanceTimersByTimeAsync(5000));
}
const clock = (time: number) =>
  new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const rows = () =>
  screen
    .queryAllByLabelText(/^(No position|Paused|Recording interrupted)/)
    .map((row) => row.props.accessibilityLabel as string);

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  setUnits('km');
});
afterEach(() => jest.useRealTimers());

const UNKNOWN = 'The reason is not known.';

test('a gap and a pause are told apart, with time and length', async () => {
  const recording: Recording = {
    ...one(700),
    segments: [
      { id: 1, cause: 'START', startedAt: at(0), endedAt: at(301) },
      { id: 2, cause: 'RESUME', startedAt: at(541), endedAt: at(700) },
    ],
  };
  await open(recording, fixes([0, 100], [214, 300], [542, 700, 2]));
  expect(rows()).toEqual([
    `No position received, ${clock(at(100))}, for 1 minute 54 seconds. ${UNKNOWN}`,
    `Paused, ${clock(at(301))}, for 4 minutes`,
  ]);
  expect(screen.getByRole('header', { name: 'Gaps and pauses' })).toBeTruthy();
  expect(
    screen.getByText(/^Without a position for 1 minute 54 seconds in all: .* not in the distance/),
  ).toBeTruthy();
  // The time is told once.
  expect(screen.queryByText(/^Another/)).toBeNull();
  // 100 + 86 + 158 steps of 2 m.
  expect(screen.getByLabelText('Distance 0.69 kilometres')).toBeTruthy();
  // Both ends of the gap, and none of the pause. No line leads across either.
  expect(mockRings).toHaveLength(2);
  const drawn = new Set(mockLines.flat().map(String));
  for (const ring of mockRings) expect(drawn).toContain(String(ring));
  expect(new Set(mockLines.map(([first]) => String(first))).size).toBe(3);
});

test('without a break nothing is said, and 15 s are none', async () => {
  await open(one(120), fixes([0, 50], [65, 120]));
  expect(screen.queryByText('Gaps and pauses')).toBeNull();
  expect(rows()).toEqual([]);
  expect(mockRings).toEqual([]);
});

test('a pause alone is no missing position', async () => {
  const recording: Recording = {
    ...one(200),
    segments: [
      { id: 1, cause: 'START', startedAt: at(0), endedAt: at(100) },
      { id: 2, cause: 'RESUME', startedAt: at(130), endedAt: at(200) },
    ],
  };
  await open(recording, fixes([0, 100], [130, 200, 2]));
  expect(rows()).toEqual([`Paused, ${clock(at(100))}, for 30 seconds`]);
  expect(screen.queryByText(/ring/)).toBeNull();
  expect(mockRings).toEqual([]);
});

test('time without a position at the end is told beside the gaps', async () => {
  await open(one(400), fixes([0, 100], [160, 200]));
  expect(rows()).toHaveLength(1);
  expect(screen.getByText(/^Another 3 minutes without a usable position/)).toBeTruthy();
});

test('a file has no gaps, and its breaks are not called pauses', async () => {
  const recording: Recording = {
    ...one(700),
    imported: true,
    segments: [
      { id: 1, cause: 'IMPORT', startedAt: at(0), endedAt: at(300) },
      { id: 2, cause: 'IMPORT', startedAt: at(541), endedAt: at(700) },
    ],
  };
  await open(recording, fixes([0, 100], [214, 300], [541, 700, 2]));
  expect(rows()).toEqual([]);
  expect(mockRings).toEqual([]);
});

test('of many gaps the longest are shown, and all on request', async () => {
  // 20 gaps of 16 to 35 s, the longest last, with 10 s between them.
  const parts: [number, number][] = [];
  let from = 0;
  for (let i = 0; i <= 20; i++) {
    parts.push([from, from + 10]);
    from += 26 + i;
  }
  await open(one(from), fixes(...parts));
  expect(rows().map((row) => /for (\d+) seconds/.exec(row)?.[1])).toEqual([
    '31',
    '32',
    '33',
    '34',
    '35',
  ]);
  expect(screen.getByText('These are the 5 longest of 20 gaps, here and on the map.')).toBeTruthy();
  expect(mockRings).toHaveLength(10);
  await fireEvent.press(screen.getByRole('button', { name: 'Show all 20 gaps' }));
  expect(rows()).toHaveLength(20);
  expect(mockRings).toHaveLength(40);
  expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
});

test('nothing here depends on the units', async () => {
  setUnits('mi');
  await open(one(300), fixes([0, 100], [160, 300]));
  expect(rows()).toEqual([`No position received, ${clock(at(100))}, for 1 minute. ${UNKNOWN}`]);
  expect(screen.getByLabelText(/^Distance .* miles$/)).toBeTruthy();
});

describe('the reason', () => {
  const reason = async (noted: RecorderEvent[] | null) => {
    await open(one(300), fixes([0, 100], [160, 300]), async () => noted);
    const [row = ''] = rows();
    return row.slice(row.indexOf('. ') + 2);
  };
  const phone = (seconds: number) => clock(at(seconds) + AHEAD);
  const saving = { powerSave: true, locationMode: 'allDisabledWhenScreenOff', screenOn: false };

  test.each<[string, RecorderEvent[] | null, string]>([
    ['no events, as before they existed', null, UNKNOWN],
    ['none about it', [], UNKNOWN],
    ['nothing out of the ordinary', gap(100, 160), UNKNOWN],
    [
      'location switched off, before the recorder noticed the gap',
      gap(100, 160, {}, [
        [102, 'locationOff'],
        [150, 'locationOn'],
      ]),
      `Location was switched off at ${phone(102)} and on again at ${phone(150)}.`,
    ],
    [
      'location switched off at another time',
      [...events([20, 'locationOff'], [30, 'locationOn']), ...gap(100, 160)],
      UNKNOWN,
    ],
    [
      'battery saver with the screen off',
      gap(100, 160, { power: saving }),
      'Battery saver was on, which switches location off while the screen is off, and the screen was off.',
    ],
    [
      'battery saver with the screen on',
      gap(100, 160, { power: { ...saving, screenOn: true } }),
      UNKNOWN,
    ],
    [
      'battery saver that does not concern this app',
      gap(100, 160, { power: { ...saving, locationMode: 'foregroundOnly' } }),
      UNKNOWN,
    ],
    [
      'the receiver stopped',
      gap(100, 160, {}, [[120, 'receiverStopped']]),
      'The satellite receiver was stopped. Why is not known.',
    ],
    [
      'few satellites in use',
      gap(100, 160, { satellites: { visible: 9, used: 2, age: 400 } }),
      'Few satellites were in use (2) at the start, and a full position needs 4. Why is not known.',
    ],
    [
      'no satellite in use',
      gap(100, 160, { satellites: { visible: 9, used: 0, age: 400 } }),
      'No satellite was in use at the start, and a full position needs 4. Why is not known.',
    ],
    [
      'a report of satellites that is old',
      gap(100, 160, { satellites: { visible: 9, used: 0, age: 60_000 } }),
      UNKNOWN,
    ],
    [
      'a report from the end of the gap',
      gap(100, 160, { length: 60_000, satellites: { visible: 9, used: 0, age: 400 } }),
      UNKNOWN,
    ],
    ['events about another gap', gap(20, 60, { satellites: { used: 0, age: 1 } }), UNKNOWN],
    [
      'events of another segment',
      gap(100, 160, { satellites: { used: 0, age: 1 } }).map((event) => ({ ...event, segment: 2 })),
      UNKNOWN,
    ],
  ])('%s', async (_, noted, text) => {
    expect(await reason(noted)).toBe(text);
  });

  test('positions that could not be saved were received', async () => {
    const stored = (lost: number) =>
      events([101, 'storageFailed'], [160, 'storageWorks', { lost }]).map((event) => ({
        ...event,
        time: event.time - AHEAD,
      }));
    expect(await reason(stored(59))).toBe('Positions arrived, but the phone could not save them.');
    expect(rows()[0]).toMatch(/^No position saved, /);
    await screen.unmount();
    expect(await reason(stored(0))).toBe(UNKNOWN);
    expect(rows()[0]).toMatch(/^No position received, /);
  });

  test('events that cannot be read', async () => {
    await open(one(300), fixes([0, 100], [160, 300]), () => Promise.reject(new Error('damaged')));
    expect(rows()[0]).toContain(UNKNOWN);
  });

  test.each([
    ['lowMemory', 'Android ended the app because memory was short.'],
    ['signaled', UNKNOWN],
    ['notKnown', UNKNOWN],
    ['toString', UNKNOWN],
  ])('of an interruption: %s', async (code, text) => {
    const recording: Recording = {
      ...one(300),
      segments: [
        { id: 1, cause: 'START', startedAt: at(0) },
        { id: 2, cause: 'RESTART', startedAt: at(112), endedAt: at(300) },
      ],
    };
    await open(recording, fixes([0, 100], [114, 300, 2]), async () =>
      events([112, 'processEnded', { reason: code }, 2]),
    );
    expect(rows()).toEqual([`Recording interrupted, ${clock(at(100))}, for 14 seconds. ${text}`]);
    expect(mockRings).toHaveLength(2);
  });
});
