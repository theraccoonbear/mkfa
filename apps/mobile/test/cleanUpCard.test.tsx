import { act, fireEvent, render, screen } from '@testing-library/react-native';
import geodesic from 'geographiclib-geodesic';
import { sliding } from '../../../packages/core/test/flaky';
import type { Fix, Recording } from '../modules/recorder';
import { choose } from '../src/history/choice';
import { createExamples } from '../src/history/examples';
import { RecordingScreen } from '../src/history/RecordingScreen';
import { setUnits } from '../src/units';
import { both, hike, ride } from './ride';
import { T0 } from './walk';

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
const mockSettings = new Map<string, string>();
jest.mock('../src/setting', () => ({
  readSetting: (name: string) => mockSettings.get(name),
  writeSetting: (name: string, value: string) => void mockSettings.set(name, value),
}));

/** The walk leads to 60 degrees, so this is to its right. */
const aside = (fix: Fix, metres: number): Fix => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(fix.lat, fix.lon, 150, metres);
  if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib gave no point');
  return { ...fix, lat: lat2, lon: lon2 };
};
/** One fix is 500 m off, for one second. */
const jumped = (fixes: readonly Fix[]) =>
  fixes.map((fix, i) => (i === 450 ? aside(fix, 500) : fix));

const recordingOf = (fixes: readonly Fix[]): Recording => {
  const [startedAt = T0, endedAt = T0] = [fixes[0]?.time, fixes.at(-1)?.time];
  const segments = [{ id: 1, cause: 'START' as const, startedAt, endedAt }];
  return { id: 1, startedAt, endedAt, segments };
};
const tick = () => act(() => jest.advanceTimersByTimeAsync(3000));
async function open(fixes: readonly Fix[]) {
  const source = {
    ...createExamples(),
    find: async () => recordingOf(fixes),
    fixes: async (_: number, after: number) => fixes.filter((fix) => fix.id > after),
  };
  await render(<RecordingScreen source={source} id={1} back={() => undefined} />);
  await tick();
  expect(screen.getByRole('button', { name: 'Delete recording' })).toBeTruthy();
}
const title = () => screen.queryByRole('header', { name: 'What KFA cleaned up' });
const read = (text: string | RegExp) => expect(screen.getByText(text)).toBeTruthy();
const hear = (text: string | RegExp) => expect(screen.getByLabelText(text)).toBeTruthy();

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  choose(recordingOf(hike), undefined);
  mockSettings.clear();
  setUnits('km');
});
afterEach(() => jest.useRealTimers());

test('a jump of 500 m in a second, in both units and in whole sentences', async () => {
  const fixes = jumped(hike);
  const before = JSON.stringify(fixes);
  await open(fixes);
  expect(title()).toBeTruthy();
  read('Impressive, if we had believed your GPS.');
  // From 1.4 m/s: 500 m/s on average, 2 * 500 - 1.4 at its peak, 4 * 498.6 / 9.80665 = 203.4 g.
  read(
    /^At \d.* you were walking at 5\.0 km\/h\. Then your GPS claimed 500 m in 1 second: 1,800 km\/h\.$/,
  );
  read(
    'Starting and ending that at your own pace, even the gentlest way peaks at 3,595 km/h and pulls at least 203 g.',
  );
  read('2 seconds after it began, you were walking again at 5.0 km/h.');
  // There and back, less the 2.8 m that were walked.
  read(
    'KFA, the clean-up for routes on foot, took out 1 impossible point, and 997 m that never happened.',
  );
  read('Smaller corrections are not counted here.');
  hear(
    /^At \d.* you were walking at 5\.0 kilometres per hour\. Then your GPS claimed 500 metres in 1 second: 1,800 kilometres per hour\.$/,
  );
  hear(/peaks at 3,595 kilometres per hour and pulls at least 203 times the force of gravity\.$/);
  hear(/, and 997 metres that never happened\.$/);

  await fireEvent.press(screen.getByRole('radio', { name: 'Miles' }));
  read(/ at 3\.1 mph\. Then your GPS claimed 1640 ft in 1 second: 1,118 mph\.$/);
  read(/ peaks at 2,234 mph and pulls at least 203 g\.$/);
  read(/, and 3272 ft that never happened\.$/);
  hear(/ claimed 1640 feet in 1 second: 1,118 miles per hour\.$/);

  // The numbers of the recording are those of the walk: 900 s at 1.4 m/s.
  expect(screen.getByLabelText('Distance 0.78 miles')).toBeTruthy();
  expect(JSON.stringify(fixes)).toBe(before);
});

test('a bad start has nothing before it to compare with', async () => {
  await open(hike.map((fix, i) => (i < 3 ? aside(fix, 500) : fix)));
  read(/^At \d[^.]* your GPS claimed 500 m in 1 second: 1,800 km\/h\.$/);
  read('3 seconds after it began, you were walking at 5.0 km/h.');
  read(/ took out 3 impossible points, and 503 m that never happened\.$/);
});

test('it makes room for a question', async () => {
  await open(jumped(hike));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete recording' }));
  expect(title()).toBeNull();
});

test('of a hike and a drive it is about the hike', async () => {
  await open(both);
  expect(title()).toBeNull();
  await screen.unmount();
  await open(jumped(both));
  read(/ took out 1 impossible point, and 997 m that never happened\.$/);
});

test.each([
  ['a walk without errors', hike],
  ['a drive', ride(600).map((fix, i) => (i === 300 ? aside(fix, 500) : fix))],
  [
    'no reliable route',
    sliding(1500).fixes.map((fix, i) => ({ ...fix, id: i + 1, speed: 1.4 })) as readonly Fix[],
  ],
])('there is none: %s', async (_, fixes) => {
  await open(fixes);
  expect(title()).toBeNull();
});

test('there is none when the user wants the recording as it is', async () => {
  const fixes = jumped(hike);
  choose(recordingOf(fixes), 'asRecorded');
  await open(fixes);
  read('Shown as recorded.');
  expect(title()).toBeNull();
});
