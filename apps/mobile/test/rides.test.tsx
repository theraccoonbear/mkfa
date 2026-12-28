import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Fix, Recording } from '../modules/recorder';
import { createExamples } from '../src/history/examples';
import { RecordingScreen } from '../src/history/RecordingScreen';
import { RecordingsScreen } from '../src/history/RecordingsScreen';
import { choose } from '../src/history/choice';
import { setUnits } from '../src/units';
import { T0, walk } from './walk';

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
      mockLines.set(id, data.coordinates ?? []);
      return null;
    },
  };
});
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
const mockSettings = new Map<string, string>();
jest.mock('../src/setting', () => ({
  readSetting: (name: string) => mockSettings.get(name),
  writeSetting: (name: string, value: string) => void mockSettings.set(name, value),
}));

const RIDE = 20;
/** Metres: 15 minutes on foot at 1.4 m/s. */
const HIKE = 900 * 1.4;
/** A fix a second: on foot from the start, then straight on at 20 m/s, as the receiver measures. */
const hike = walk(0, 901, 1, 1, 1.4).map((fix) => ({ ...fix, speed: 1.4 }));
const ride = (seconds: number, from = HIKE / RIDE) =>
  walk(from + 1, from + 1 + seconds, 1, 1, RIDE).map((fix, i) => ({
    ...fix,
    id: 902 + i,
    time: T0 + (901 + i) * 1000,
    speed: RIDE,
  }));
const both: readonly Fix[] = [...hike, ...ride(360)];

let removed: number[];
const recordingOf = (fixes: readonly Fix[]): Recording => {
  const endedAt = fixes.at(-1)?.time ?? T0;
  return {
    id: 1,
    startedAt: T0,
    endedAt,
    segments: [{ id: 1, cause: 'START', startedAt: T0, endedAt }],
  };
};
const sourceOf = (fixes: readonly Fix[]) => {
  const recording = recordingOf(fixes);
  const { id, startedAt, endedAt = 0 } = recording;
  return {
    ...createExamples(),
    finished: async () => [{ id, startedAt, endedAt }],
    find: async () => recording,
    fixes: async (_: number, after: number) => fixes.filter((fix) => fix.id > after),
    remove: async (one: number) => void removed.push(one),
  };
};
const tick = () => act(() => jest.advanceTimersByTimeAsync(3000));
async function open(fixes: readonly Fix[]) {
  await render(<RecordingScreen source={sourceOf(fixes)} id={1} back={() => undefined} />);
  await tick();
  expect(everything()).not.toMatch(/NaN|Infinity|undefined/);
}
const everything = () => JSON.stringify(screen.toJSON());
const read = (text: string | RegExp) => expect(screen.getByText(text)).toBeTruthy();
const press = async (name: string) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await tick();
};
const button = (name: string) => screen.queryByRole('button', { name });
/** The only number that a label with this pattern has. */
const number = (label: RegExp) =>
  Number(label.exec(screen.getByLabelText(label).props.accessibilityLabel)?.[1]);
const near = (actual: number, expected: number, off: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(off);

const CARD =
  'A part of this recording was too fast for walking. It is shown as recorded and is not in the numbers on foot.';

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  mockLines.clear();
  removed = [];
  choose(recordingOf(both), undefined);
  mockSettings.clear();
  setUnits('km');
});
afterEach(() => {
  jest.useRealTimers();
});

test('a hike and the drive home: which part is which, each with its own numbers', async () => {
  const before = JSON.stringify(both);
  await open(both);
  read(CARD);
  expect(screen.getByRole('header', { name: 'On foot' })).toBeTruthy();
  // The boundary is within a minute, in which the hike makes 84 m and the drive 1.2 km.
  near(number(/^Distance ([\d.]+) kilometres$/), 1.26, 0.084 + 0.02);
  near(number(/^Duration (\d+) minutes$/), 15, 1);
  near(number(/^Not on foot: ([\d.]+) kilometres in \d+ minutes, as recorded$/), 7.2, 1.2);
  near(number(/^Not on foot: [\d.]+ kilometres in (\d+) minutes, as recorded$/), 6, 1);
  read(/^Not on foot: \d\.\d\d km in 0:0\d:\d\d, as recorded$/);
  read('On the map this is the white line with dark edges.');
  // The hike is 5.04 km/h, and nothing of the drive is in that.
  near(number(/^Moving ([\d.]+) kilometres per hour/), 5.04, 0.2);
  read('Splits per kilometre');
  // One card, and no joke about a part.
  expect(everything()).not.toMatch(/jetpack|No reliable route|cleaned up|ithout a position/);
  expect(JSON.stringify(both)).toBe(before);

  await fireEvent.press(screen.getByRole('radio', { name: 'Miles' }));
  near(number(/^Distance ([\d.]+) miles$/), 0.78, 0.07);
  near(number(/^Not on foot: ([\d.]+) miles in \d+ minutes, as recorded$/), 4.47, 0.75);
  read(/^Not on foot: \d\.\d\d mi in /);
});

test('the map has the route of the hike and the ride as received, in lines of their own', async () => {
  await open(both);
  const received = both.map(({ lat, lon }) => JSON.stringify([lon, lat]));
  const [line = []] = mockLines.get('rides') as unknown[][];
  // To the last fix, without a hole.
  const ridden = line.map((position) => JSON.stringify(position));
  expect(ridden).toEqual(received.slice(-ridden.length));
  near(ridden.length, 360, 60);
  const route = [...mockLines].filter(([id]) => id.startsWith('track-')).flatMap(([, all]) => all);
  near(route.length, 901, 60);
  // The end of the recording is that of the ride.
  const { lat, lon } = both.at(-1) as Fix;
  expect(mockLines.get('last')).toEqual([lon, lat]);
  await fireEvent(
    screen.getByRole('switch', { name: 'Show the points as received' }),
    'valueChange',
    true,
  );
  expect(mockLines.get('rides')).toEqual([line]);
});

test('a gap in the ride is not connected and is in no number on foot', async () => {
  await open([...hike, ...ride(1200).filter((_, i) => i < 300 || i >= 700)]);
  expect(mockLines.get('rides')).toHaveLength(2);
  near(number(/^Duration (\d+) minutes$/), 15, 1);
  read(/^The way during a gap is in no distance\./);
  expect(everything()).not.toMatch(/ithout a position/);
});

test('two rides have a line each', async () => {
  const start = walk(0, 300, 1, 1, RIDE).map((fix) => ({ ...fix, speed: RIDE }));
  const from = (300 * RIDE) / 1.4;
  const between = walk(from, from + 900, 1, 1, 1.4).map((fix, i) => ({
    ...fix,
    id: 301 + i,
    time: T0 + (300 + i) * 1000,
    speed: 1.4,
  }));
  const end = ride(300, (300 * RIDE + 899 * 1.4) / RIDE).map((fix, i) => ({
    ...fix,
    id: 1201 + i,
    time: T0 + (1200 + i) * 1000,
  }));
  await open([...start, ...between, ...end]);
  read(/^Parts of this recording were too fast for walking\./);
  expect(screen.getAllByLabelText(/^Not on foot: .*, as recorded$/)).toHaveLength(2);
  near(number(/^Duration (\d+) minutes$/), 15, 2);
});

describe('the user has the last word', () => {
  test('on foot after all, and back', async () => {
    await open(both);
    await press('This was on foot');
    expect(screen.queryByText(CARD)).toBeNull();
    read('You said that all of this was on foot.');
    // The whole time is in it now: 21 minutes.
    near(number(/^Duration (\d+) minutes$/), 21, 0);
    expect(screen.queryByLabelText(/^Not on foot/)).toBeNull();
    expect(button('Show as recorded')).toBeNull();

    // Another time, and after a restart.
    await screen.unmount();
    expect(mockSettings.get('on-foot')).toBe(`1 ${T0} onFoot\n`);
    await open(both);
    read('You said that all of this was on foot.');
    await press('Undo this choice');
    read(CARD);
    expect(mockSettings.get('on-foot')).toBe('');
  });

  test('as recorded, also for a walk', async () => {
    await open(hike);
    expect(button('This was on foot')).toBeNull();
    await press('Show as recorded');
    read('Shown as recorded.');
    read('You chose this, so the clean-up for routes on foot was not used.');
    expect(screen.getByRole('header', { name: 'As recorded, not cleaned up' })).toBeTruthy();
    expect(screen.queryByText(/^Splits/)).toBeNull();
    expect(everything()).not.toMatch(/faster than|too fast/);
    await press('Undo this choice');
    read('Splits per kilometre');
  });

  test('a drive that was none', async () => {
    await open(ride(600));
    expect(button('Show as recorded')).toBeNull();
    await press('This was on foot');
    expect(everything()).not.toMatch(/s recorded/);
    expect(button('Undo this choice')).toBeTruthy();
  });

  test('and the choice goes with the recording', async () => {
    await open(both);
    await press('Show as recorded');
    await press('Delete recording');
    expect(screen.queryByText('Shown as recorded.')).toBeNull();
    await press('Delete');
    expect(removed).toEqual([1]);
    expect(mockSettings.get('on-foot')).toBe('');
  });
});

test.each([
  ['a hike and a drive', both, 'The part on foot', undefined],
  ['a drive', ride(600), 'Not on foot', undefined],
  ['a walk that is wanted as recorded', hike, 'As recorded', 'asRecorded'],
  ['a walk', hike, undefined, undefined],
] as const)('the list says what the numbers are of: %s', async (_, fixes, note, choice) => {
  choose(recordingOf(fixes), choice);
  await render(
    <RecordingsScreen
      source={sourceOf(fixes)}
      covered={false}
      open={() => undefined}
      back={() => undefined}
    />,
  );
  await tick();
  const row = screen.getByRole('button', { name: /kilometres, \d+ minutes/ });
  const label: string = row.props.accessibilityLabel;
  if (note) {
    read(note);
    expect(label).toMatch(new RegExp(`minutes, ${note.toLowerCase()}$`));
  } else expect(label).toMatch(/minutes$/);
});
