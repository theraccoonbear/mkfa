import type { Geoid } from '@mkfa/core';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Fix, Recording } from '../modules/recorder';
import { SHARE_LABELS } from '../src/gpx/files';
import { createExamples } from '../src/history/examples';
import { RecordingScreen } from '../src/history/RecordingScreen';
import { setUnits } from '../src/units';
import { STEP, T0, walk } from './walk';

const mockLoad = jest.fn();
jest.mock('@mkfa/core', () => {
  const core = jest.requireActual('@mkfa/core');
  return { ...core, loadGeoid: () => mockLoad() };
});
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
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { document: 'documents' },
  File: class {
    readonly path: string;
    constructor(...parts: string[]) {
      this.path = parts.join('/');
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    textSync() {
      return mockFiles.get(this.path);
    }
    writeSync(text: string) {
      mockFiles.set(this.path, text);
    }
  },
}));

/**
 * Jest cannot load the model, which is an import() in packages/core. This is the
 * height of sea level at the start of the walk by GeoidEval, see geoid.test.ts.
 */
const SEA_LEVEL = -35.38;
const geoid: Geoid = {
  height: () => SEA_LEVEL,
  elevation: ({ altitude }) => (altitude === undefined ? undefined : altitude - SEA_LEVEL),
};

/** Opens a recording of so many seconds with these fixes, and waits for everything. */
async function open(
  fixes: readonly Fix[],
  seconds: number,
  from: Partial<Recording> = {},
  follow?: () => void,
) {
  const recording: Recording = {
    id: 1,
    startedAt: T0,
    endedAt: T0 + seconds * 1000,
    segments: [{ id: 1, cause: 'START', startedAt: T0, endedAt: T0 + seconds * 1000 }],
    ...from,
  };
  const source = {
    ...createExamples(),
    find: async () => recording,
    fixes: async (_: number, after: number) => fixes.filter(({ id }) => id > after),
  };
  await render(<RecordingScreen source={source} id={1} follow={follow} back={() => undefined} />);
  await act(() => jest.advanceTimersByTimeAsync(1000));
  expect(everything()).not.toMatch(/NaN|Infinity|undefined/);
}
const said = (label: string | RegExp) => expect(screen.getByLabelText(label)).toBeTruthy();
const read = (text: string | RegExp) => expect(screen.getByText(text)).toBeTruthy();
const everything = () => JSON.stringify(screen.toJSON());

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  mockLoad.mockReset().mockResolvedValue(geoid);
  // The heights of the ground are in ground.test.tsx.
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  setUnits('km');
});
afterEach(() => {
  jest.useRealTimers();
});

// 3.2 km at 2 m/s, 100 s without a position, 160 m up from 335 m
// above sea level.
const climb = walk(0, 321).map((fix, i) => ({ ...fix, altitude: 299.62 + i / 2 }));

test('the numbers of a recording', async () => {
  await open(climb, 1700);
  said('Moving time 26 minutes');
  // 3,200 m in 1,700 s are 1.882 m/s: 6.8 km/h, 531 s per kilometre.
  said('Average 6.8 kilometres per hour, 8 minutes 51 seconds per kilometre');
  said('Moving 7.2 kilometres per hour, 8 minutes 20 seconds per kilometre');
  read('7.2 km/h\n8:20 /km');
  said('Climb 160 metres');
  said('Descent 0 metres');
  said('Lowest 335 metres');
  read(/^Without a position for 1 minute:/);
  read('Splits per kilometre');
  said('Kilometre 3, moving time 8 minutes 20 seconds, moving speed 7.2 kilometres per hour');
  said(
    'Last 0.20 kilometres, moving time 1 minute 40 seconds, moving speed 7.2 kilometres per hour',
  );
  expect(screen.queryByLabelText(/^Kilometre 4/)).toBeNull();
});

test('the profile has labels with units, and a sentence for a screen reader', async () => {
  await open(climb, 1600);
  const profile = screen.getByRole('image', {
    name: /^Elevation profile over 3\.20 kilometres\. Starts at 335 metres, lowest 335 metres at 0\.00 kilometres, highest 495 metres at 3\.20 kilometres, ends at 495 metres\.$/,
  });
  await fireEvent(profile, 'layout', { nativeEvent: { layout: { width: 320 } } });
  // Jest's window has double text size, for which 1 km would be too narrow a step.
  for (const label of ['300 m', '500 m', '0 km', '2 km']) read(label);
});

test('miles and feet, everywhere on the screen and after a restart', async () => {
  await open(climb, 1600);
  await fireEvent.press(screen.getByRole('radio', { name: 'Miles' }));
  // 3,200 / 1,609.344 and 160 / 0.3048
  said('Distance 1.99 miles');
  said('Moving 4.5 miles per hour, 13 minutes 25 seconds per mile');
  said('Climb 525 feet');
  read('Splits per mile');
  said('Mile 1, moving time 13 minutes 25 seconds, moving speed 4.5 miles per hour');
  expect(everything()).not.toMatch(/ km|\/km|kilometre| metres/);
  let units: string | undefined;
  jest.isolateModules(() => {
    units = jest.requireActual('../src/setting').readSetting('units');
  });
  expect(units).toBe('mi');
});

test('without any altitude the screen says so and does not load the model', async () => {
  await open(walk(0, 200), 995);
  read('This recording has no elevation data.');
  said('Moving 7.2 kilometres per hour, 8 minutes 20 seconds per kilometre');
  expect(screen.queryByLabelText(/^(Climb|Lowest|Elevation profile)/)).toBeNull();
  expect(mockLoad).not.toHaveBeenCalled();
});

test('altitudes that are missing for a while are mentioned', async () => {
  await open(
    climb.map(({ altitude, ...fix }, i) => (i > 100 && i < 200 ? fix : { ...fix, altitude })),
    1600,
  );
  read('The elevation is missing for a part of the recording.');
});

test('a model that cannot be loaded leaves the other numbers', async () => {
  const log = jest.spyOn(console, 'error');
  mockLoad.mockReset().mockRejectedValue(new Error('at 43.418, -89.745'));
  await open(climb, 1600);
  read('The elevation could not be calculated.');
  said('Moving time 26 minutes');
  expect(everything()).not.toMatch(/43\.4/);
  expect(log).not.toHaveBeenCalled();
});

test.each([
  ['a single fix', 1],
  ['two fixes', 2],
])('%s', async (_, count) => {
  await open(climb.slice(0, count), 30);
  said('Lowest 335 metres');
  said(count === 1 ? 'Average speed not known' : /^Average 1\.2 kilometres per hour, 50 minutes/);
  said(count === 1 ? 'Moving speed not known' : /^Moving 7\.2 /);
  read('The recording is too short for a profile.');
  expect(screen.queryByText(/^Splits/)).toBeNull();
});

test('many splits are shown on request', async () => {
  await open(walk(0, 6100), 6099 * STEP);
  expect(screen.getAllByLabelText(/^Kilometre \d/)).toHaveLength(50);
  await fireEvent.press(screen.getByRole('button', { name: 'Show all 61 splits' }));
  expect(screen.getAllByLabelText(/^Kilometre \d/)).toHaveLength(60);
});

test('a file with a fix every 200 seconds has a whole profile', async () => {
  await open(
    climb.filter((_, i) => i % 40 === 0),
    1600,
    { imported: true },
  );
  said(/^Elevation profile over 3\.20 kilometres/);
  said('Climb 160 metres');
  expect(screen.queryByText(/^The elevation is missing/)).toBeNull();
  expect(screen.queryByText(/^Without a position/)).toBeNull();
});

test('the statistics and the units make room for sharing', async () => {
  await open(climb, 1700);
  await fireEvent.press(screen.getByRole('button', { name: SHARE_LABELS.gpx }));
  expect(screen.queryByText('Splits per kilometre')).toBeNull();
  expect(screen.queryByText('Miles')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /^(Cancel|Close)$/ }));
  read('Splits per kilometre');
  read('Miles');
});

describe('a recording that was not made on foot', () => {
  const MPH = 0.44704;
  /** A fix a second at this speed, as the receiver measures it too. */
  const ride = (mph: number, seconds: number) =>
    walk(0, seconds + 1, 1, 1, mph * MPH).map((fix) => ({ ...fix, speed: mph * MPH }));
  const JOKE =
    'Either you were hiking with a jetpack or you got caught in a tornado. KFA not possible.';

  test('a drive has its whole distance, the playful card and no numbers for a walk', async () => {
    setUnits('mi');
    jest.mocked(globalThis.fetch).mockClear();
    await open(
      ride(50, 1200).map((fix) => ({ ...fix, altitude: 300 })),
      1200,
    );
    read(JOKE);
    read(
      'This recording is too fast for walking, so it is shown as recorded. KFA is the clean-up for routes on foot.',
    );
    expect(screen.getByRole('header', { name: 'As recorded, not cleaned up' })).toBeTruthy();
    // 20 minutes at 50 mph.
    said('Distance 16.67 miles');
    said('Duration 20 minutes');
    said('Average 50.0 miles per hour');
    said('Highest 50.0 miles per hour');
    expect(everything()).not.toMatch(
      /No reliable route|Moving|Climb|Descent|Splits|Elevation|corrected|as received|\/mi|per mile|ithout a position|no position/,
    );
    // Neither the model of sea level nor the heights of the ground.
    expect(mockLoad).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  test('a bicycle gets the neutral card, in the chosen units', async () => {
    await open(ride(15, 1200), 1200);
    read('Shown as recorded.');
    read(
      'This was faster than walking or running, so the clean-up for routes on foot was not used.',
    );
    expect(everything()).not.toMatch(/jetpack|KFA/);
    // 15 mph are 24.14 km/h, for 20 minutes 8.05 km.
    said('Distance 8.05 kilometres');
    said('Average 24.1 kilometres per hour');
    await fireEvent.press(screen.getByRole('radio', { name: 'Miles' }));
    said('Distance 5.00 miles');
    said('Highest 15.0 miles per hour');
  });

  const gap = (seconds: number) => ride(50, 1200).filter((_, i) => i < 300 || i >= 300 + seconds);
  const incomplete = /so the distance is incomplete and the average too low\.$/;

  test('the time of a gap is told once, by the list', async () => {
    await open(gap(300), 1200);
    read(/^Without a position for 5 minutes 1 second in all:/);
    read(incomplete);
    expect(screen.queryByText(/here was no position/)).toBeNull();
  });

  test('a gap of less than a minute is only in the list', async () => {
    await open(gap(30), 1200);
    read(/^Without a position for 31 seconds in all:/);
    expect(screen.queryByText(incomplete)).toBeNull();
  });

  test('time without a position beside the gaps is told too', async () => {
    await open(gap(300), 1380);
    read(/^Without a position for 5 minutes 1 second in all:/);
    read(/^There was no position for another 3 minutes\./);
    read(incomplete);
  });

  test('time without a position is told where there is no list', async () => {
    await open(ride(50, 1200), 1380);
    expect(screen.queryByText('Gaps and pauses')).toBeNull();
    read(/^For 3 minutes there was no position, or the next one came after more than 15 seconds\./);
    read(incomplete);
  });

  test('a file without speeds has no highest one', async () => {
    await open(walk(0, 1201, 1, 1, 50 * MPH), 1200, { imported: true });
    read(JOKE);
    expect(screen.queryByLabelText(/^Highest/)).toBeNull();
  });

  test('a run and a walk with bad positions stay with KFA', async () => {
    await open(ride(13, 1200), 1200);
    said(/^Moving time/);
    expect(everything()).not.toMatch(/Shown as recorded|As recorded,/);
    await screen.unmount();
    // Slides away at 15 m/s for 2 minutes and back, while the receiver measures a walk.
    const slide = walk(0, 1201, 1, 1, 1.4).map((fix, i) => ({
      ...fix,
      lat: fix.lat + (Math.max(0, 120 - Math.abs(i - 600)) * 15) / 111_200,
      speed: 1.4,
    }));
    await open(slide, 1200);
    said(/^Moving time/);
    read(/ of 1201 points corrected$/);
    expect(everything()).not.toMatch(/Shown as recorded|As recorded,/);
  });

  test('the card makes room for the question before deleting', async () => {
    await open(ride(50, 600), 600);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete recording' }));
    expect(screen.queryByText(JOKE)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep' }));
    read(JOKE);
  });
});

describe('a walk with bad positions throughout', () => {
  // 30 minutes at 1.4 m/s, sliding 1.8 km to the north in 150 s and back, again and again.
  const bad = walk(0, 1801, 1, 1, 1.4).map((fix, i) => ({
    ...fix,
    lat: fix.lat + (12 * Math.min(i % 300, 300 - (i % 300))) / 111_200,
    altitude: 300,
  }));

  test('opens as received, and says why there is no route', async () => {
    await open(bad, 1800);
    expect(
      screen.getByRole('header', { name: 'No reliable route could be worked out.' }),
    ).toBeTruthy();
    read(/^Most of the received positions do not fit any route on foot, as happens with bad/);
    said('Duration 30 minutes');
    // 12 slides of 1.8 km and the walk across them: at least 21.6 km, at most 2.52 km more.
    const [, metres] =
      /Distance ([\d.]+) kilometres/.exec(
        screen.getByLabelText(/^Distance/).props.accessibilityLabel,
      ) ?? [];
    expect(Number(metres)).toBeGreaterThan(21.5);
    expect(Number(metres)).toBeLessThan(24.2);
    expect(everything()).not.toMatch(
      /cannot be read|jetpack|Moving|Climb|Splits|corrected|Points as received|ithout a position/,
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Miles' }));
    said(/^Distance 1[345]\.\d\d miles$/);
  });

  test('is not offered to be followed, but can be shared and deleted', async () => {
    await open(bad, 1800, {}, () => undefined);
    expect(screen.queryByRole('button', { name: 'Follow this route' })).toBeNull();
    expect(screen.getByRole('button', { name: SHARE_LABELS.gpx })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete recording' })).toBeTruthy();
  });
});

test.each<[string, Fix[]]>([
  ['no fixes', []],
  ['equal times', walk(0, 20).map((fix) => ({ ...fix, time: T0 }))],
  ['no valid position', walk(0, 20).map((fix) => ({ ...fix, lat: 91 }))],
])('a recording with %s opens', async (_, fixes) => {
  await open(fixes, 100);
  said('Distance 0.00 kilometres');
  said('Duration 1 minute');
  expect(everything()).not.toMatch(/cannot be read|No reliable route/);
});

test('the statistics make room for the question before deleting', async () => {
  await open(climb, 1600);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete recording' }));
  expect(screen.queryByText('Splits per kilometre')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Keep' }));
  read('Splits per kilometre');
});
