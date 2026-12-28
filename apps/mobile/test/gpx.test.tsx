import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { EMPTY_TRACK, extendTrack, JudgedRoute, readGpx, type SegmentedFix } from '@mkfa/core';
import { Linking, Platform } from 'react-native';
import type { ImportedRecording } from '@mkfa/core';
import { App } from '../src/App';
import { preview, writeRecording } from '../src/gpx/convert';
import { exportName, MAX_FILE_BYTES } from '../src/gpx/limits';
import { createExamples, examples } from '../src/history/examples';
import { summarize } from '../src/history/summary';
import {
  LONG_WALK,
  ON_FOOT,
  travel,
  type Travelled,
  unmeasured,
} from '../../../packages/core/test/rides';
import { hike, ride } from './ride';
import { T0, walk } from './walk';

/**
 * Jest cannot load the model, which is an import() in packages/core. This is the
 * height of sea level at the start of the walk by GeoidEval, see geoid.test.ts.
 */
const mockSeaLevel = -35.38;
jest.mock('@mkfa/core', () => ({
  ...jest.requireActual('@mkfa/core'),
  loadGeoid: async () => ({
    height: () => mockSeaLevel,
    elevation: ({ altitude }: { altitude?: number }) =>
      altitude === undefined ? undefined : altitude - mockSeaLevel,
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
const mockForeign = jest.fn<Promise<string | null>, [string, number]>();
jest.mock('../modules/recorder', () => ({
  recorder: { available: false },
  readForeignText: (uri: string, limit: number) => mockForeign(uri, limit),
}));

/** The files on the device by their address, with the size that they claim. */
const mockDisk = new Map<string, string>();
let mockWritesFail = false;
jest.mock('expo-file-system', () => {
  class Entry {
    readonly uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    get exists() {
      return [...mockDisk.keys()].some((uri) => uri === this.uri || uri.startsWith(`${this.uri}/`));
    }
    delete() {
      for (const uri of [...mockDisk.keys()]) {
        if (uri === this.uri || uri.startsWith(`${this.uri}/`)) mockDisk.delete(uri);
      }
    }
  }
  return {
    Paths: { cache: new Entry('file:///cache') },
    Directory: class extends Entry {
      create() {
        return undefined;
      }
    },
    File: class extends Entry {
      get size() {
        return mockDisk.get(this.uri)?.length ?? 0;
      }
      async text() {
        return mockDisk.get(this.uri);
      }
      async write(text: string) {
        if (mockWritesFail) throw new Error(`no space for ${text}`);
        mockDisk.set(this.uri, (mockDisk.get(this.uri) ?? '') + text);
      }
    },
  };
});
const mockShare = jest.fn<Promise<void>, [string, object]>();
let mockShared: { value: string }[] = [];
jest.mock('expo-sharing', () => ({
  shareAsync: (uri: string, options: object) => mockShare(uri, options),
  getSharedPayloads: () => mockShared,
  clearSharedPayloads: () => {
    mockShared = [];
  },
}));
const mockPick = jest.fn();
jest.mock('expo-document-picker', () => ({ getDocumentAsync: () => mockPick() }));

const tick = (ms = 1000) => act(() => jest.advanceTimersByTimeAsync(ms));
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await tick();
};
const rows = () => screen.queryAllByRole('button', { name: /kilometres|not calculated/ });

const PICKED = 'file:///cache/DocumentPicker/x.gpx';
const gpx = (content: string) =>
  `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test">${content}</gpx>`;
/** So many steps of 10 m along one line, with a point every so many steps. */
const track = (steps: number, every = 1) =>
  trackOf(walk(0, steps + 1).filter((_, i) => i % every === 0));
const trackOf = (fixes: readonly SegmentedFix[]) =>
  `<trk><name>Secret place</name><trkseg>${fixes
    .map(
      ({ lat, lon, time }) =>
        `<trkpt lat="${lat}" lon="${lon}"><ele>250</ele><time>${new Date(time).toISOString()}</time></trkpt>`,
    )
    .join('')}</trkseg></trk>`;

const openList = async () => {
  await render(<App />);
  await tick();
  await press('Recordings');
};
const pick = async (text: string) => {
  mockDisk.set(PICKED, text);
  mockPick.mockResolvedValue({ canceled: false, assets: [{ uri: PICKED, name: 'x.gpx' }] });
  await press('Open GPX file');
};

let onUrl: ((event: { url: string }) => void) | undefined;
beforeEach(() => {
  jest.useFakeTimers({ now: T0 + 30 * 86_400_000 });
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  jest.spyOn(Linking, 'addEventListener').mockImplementation((_, listener) => {
    onUrl = listener;
    return { remove: () => undefined } as ReturnType<typeof Linking.addEventListener>;
  });
  mockDisk.clear();
  mockWritesFail = false;
  mockShare.mockReset().mockResolvedValue(undefined);
  mockPick.mockReset();
  mockForeign.mockReset();
});
afterEach(async () => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  // What a test has added.
  for (const { id } of await examples.finished()) if (id > 3) await examples.remove(id);
});

describe('sharing', () => {
  const openShare = async () => {
    await openList();
    await fireEvent.press(rows()[0] as ReturnType<typeof rows>[number]);
    await tick();
    await press('Share as GPX');
  };
  const files = () => [...mockDisk.keys()];

  test('says what the file contains, shares it from a private place and removes it', async () => {
    mockDisk.set('file:///cache/gpx-export/old/left-over.gpx', 'x');
    await openShare();
    expect(files()).toHaveLength(1);
    const [uri = ''] = files();
    // The directory cannot be guessed, and the name tells only the time.
    expect(uri).toMatch(/^file:\/\/\/cache\/gpx-export\/[0-9a-f-]{36}\/mkfa-2026-09-12-0805\.gpx$/);
    const points = readGpx(mockDisk.get(uri) ?? '').tracks.flatMap(({ segments }) =>
      segments.flat(),
    );
    expect(
      screen.getByText(new RegExp(`start and end: ${points.length} points as received`)),
    ).toBeTruthy();
    expect(screen.getByText(/the time of every point, from Sat, Sep 12, 2026/)).toBeTruthy();
    expect(mockShare).not.toHaveBeenCalled();

    await press('Share file');
    expect(mockShare).toHaveBeenCalledTimes(1);
    expect(mockShare.mock.calls[0]?.[0]).toBe(uri);
    expect(screen.getByRole('button', { name: 'Share as GPX' })).toBeTruthy();
    // The other app may still be reading it.
    expect(files()).toEqual([uri]);
    await tick(10 * 60_000);
    expect(files()).toEqual([]);
  });

  test('raw data is every stored fix, shown and shared like a GPX file', async () => {
    await openList();
    await fireEvent.press(rows()[0] as ReturnType<typeof rows>[number]);
    await tick();
    await press('Share raw data');
    const [uri = ''] = files();
    expect(uri).toMatch(/\/mkfa-2026-09-12-0805\.json$/);
    const [newest] = await examples.finished();
    const stored = await examples.fixes(newest?.id ?? 0, 0);
    expect(JSON.parse(mockDisk.get(uri) ?? '').fixes).toEqual(stored);
    expect(screen.getByText(new RegExp(`start and end: ${stored.length} points`))).toBeTruthy();
    expect(screen.getByText(/accuracy, altitude and measured speed/)).toBeTruthy();
    expect(screen.queryByText(/left out/)).toBeNull();
    expect(mockShare).not.toHaveBeenCalled();
    await press('Share file');
    expect(mockShare).toHaveBeenCalledWith(
      uri,
      expect.objectContaining(Platform.OS === 'ios' ? {} : { mimeType: 'application/json' }),
    );
  });

  test('events of the recorder are named before they are shared', async () => {
    const event = { id: 1, segment: 1, time: 0, kind: 'locationOff', value: {} };
    const events = jest.spyOn(examples, 'events').mockResolvedValue([event]);
    const named = /what can explain gaps/;
    await openShare();
    expect(screen.queryByText(named)).toBeNull();
    await press('Cancel');
    await press('Share raw data');
    expect(screen.getByText(named)).toBeTruthy();
    events.mockRestore();
  });

  test('leaves no file when it is cancelled or the screen is left', async () => {
    await openShare();
    expect(files()).toHaveLength(1);
    await press('Cancel');
    expect(files()).toEqual([]);
    await press('Share as GPX');
    expect(files()).toHaveLength(1);
    await press('Back');
    expect(files()).toEqual([]);
  });

  test('a file that cannot be written or shared is explained without the error', async () => {
    mockWritesFail = true;
    await openShare();
    expect(screen.getByText('The file could not be written. Is the storage full?')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share file' })).toBeNull();
    await press('Close');
    mockWritesFail = false;
    mockShare.mockRejectedValue(new Error('at 43.4'));
    await press('Share as GPX');
    await press('Share file');
    expect(screen.getByText('The file could not be shared.')).toBeTruthy();
  });

  test('names a file by the local time of its start', () => {
    expect(exportName(new Date(2026, 0, 2, 3, 4).getTime(), 'gpx')).toBe(
      'mkfa-2026-01-02-0304.gpx',
    );
  });
});

describe('opening', () => {
  test('shows what is in the file, adds it and opens the recording', async () => {
    await openList();
    await pick(gpx(track(120)));
    expect(mockDisk.has(PICKED)).toBe(false);
    // 120 steps of 10 m, placed with GeographicLib.
    expect(screen.getByText('1.20 km')).toBeTruthy();
    expect(screen.getByText('0:10:00')).toBeTruthy();
    expect(screen.getByText(/^121 points, from Thu, Jan 1, 2026/)).toBeTruthy();
    expect(screen.queryByText(/Secret/)).toBeNull();
    await press('Add to recordings');
    expect(screen.getByText('1.20 km')).toBeTruthy();
    await press('Back');
    expect(rows()).toHaveLength(4);
    // Older than the examples, so it is the last.
    await fireEvent.press(rows()[3] as ReturnType<typeof rows>[number]);
    await tick();
    await press('Delete recording');
    await press('Delete');
    expect(rows()).toHaveLength(3);
  });

  test('two taps add it once, and cancelling adds nothing', async () => {
    const add = jest.spyOn(examples, 'add');
    await openList();
    await pick(gpx(track(10)));
    await press('Cancel');
    expect(rows()).toHaveLength(3);
    await pick(gpx(track(10)));
    const button = screen.getByRole('button', { name: 'Add to recordings' });
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await tick();
    expect(add).toHaveBeenCalledTimes(1);
  });

  test('a failure while adding says that nothing was added', async () => {
    jest.spyOn(examples, 'add').mockRejectedValue(new Error('at 43.4'));
    await openList();
    await pick(gpx(track(10)));
    await press('Add to recordings');
    expect(screen.getByText(/^Nothing was added/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add to recordings' })).toBeTruthy();
  });

  test('several tracks become several recordings, and doubts are named', async () => {
    const future = '<trkpt lat="43.4" lon="-89.7"><time>2999-01-01T00:00:00Z</time></trkpt>';
    const back = '<trkpt lat="43.4" lon="-89.7"><time>2026-01-01T00:00:00Z</time></trkpt>';
    const bare = '<trkpt lat="43.4" lon="-89.7"/>';
    await openList();
    await pick(gpx(`${track(10)}<trk><trkseg>${future}${back}${bare}</trkseg></trk>`));
    for (const note of [
      'The file has 2 tracks. Each becomes a recording.',
      'Left out, because the time is missing: 1 point.',
      'The time goes back 1 time in the file.',
      'The file has times in the future. They are kept as they are.',
    ]) {
      expect(screen.getByText(note)).toBeTruthy();
    }
    await press('Add 2 recordings');
    expect(rows()).toHaveLength(5);
  });

  test('a file of a drive shows its way, and says that it is as recorded', async () => {
    await openList();
    await pick(gpx(trackOf(ride(900))));
    // 899 steps of 20 m, placed with GeographicLib.
    expect(screen.getByText('17.98 km')).toBeTruthy();
    expect(screen.getByText('0:14:59')).toBeTruthy();
    expect(screen.getByText('Shown as recorded.')).toBeTruthy();
    expect(screen.queryByText('On foot')).toBeNull();
    await press('Add to recordings');
    expect(screen.getByText('17.98 km')).toBeTruthy();
    expect(screen.getByText('Shown as recorded.')).toBeTruthy();
    await press('Delete recording');
    await press('Delete');
  });

  test('a hike and the drive home are told apart before the file is added', async () => {
    await openList();
    await pick(gpx(trackOf([...hike, ...ride(900)])));
    expect(
      screen.getByText(
        'A part of this recording was too fast for walking. It is shown as recorded and is not in the numbers on foot.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('header', { name: 'On foot' })).toBeTruthy();
    const shown = () =>
      [/^Distance /, /^Duration /, /^Not on foot: /].map(
        (label): string => screen.getByLabelText(label).props.accessibilityLabel,
      );
    const before = shown();
    await press('Add to recordings');
    expect(screen.getByRole('button', { name: 'Delete recording' })).toBeTruthy();
    expect(shown()).toEqual(before);
    await press('Delete recording');
    await press('Delete');
  });

  test('a walk and a drive that are two tracks have numbers of their own', async () => {
    await openList();
    await pick(gpx(trackOf(hike) + trackOf(ride(900))));
    expect(screen.getByText(/^A part of this file was too fast for walking\./)).toBeTruthy();
    // By how they were made: 900 s at 1.4 m/s, and 899 s at 20 m/s.
    expect(screen.getByText('1.26 km')).toBeTruthy();
    expect(screen.getByText('0:15:00')).toBeTruthy();
    expect(screen.getByText('Not on foot: 17.98 km in 0:14:59, as recorded')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add 2 recordings' })).toBeTruthy();
    await press('Cancel');
  });

  const point = '<trkpt lat="43.418" lon="-89.745"/>';
  test.each([
    ['text', 'hello 43.418', 'This is not a GPX file that the app can read.'],
    [
      'GPX 1.0',
      '<gpx xmlns="http://www.topografix.com/GPX/1/0"/>',
      'The file is not in version 1.1 of GPX, the only one that the app reads.',
    ],
    [
      'a wrong position',
      gpx(`<trk><trkseg>\n${point.replace('43', '143')}</trkseg></trk>`),
      'The GPX file is damaged or incomplete, at line 2.',
    ],
    [
      'no times',
      gpx(`<trk><trkseg>${point}</trkseg></trk>`),
      /^The track in this file has no times/,
    ],
    [
      'a route',
      gpx('<rte><rtept lat="43.418" lon="-89.745"/></rte>'),
      /^The file has no recorded track/,
    ],
    ['too much', 'x'.repeat(MAX_FILE_BYTES + 1), 'The file is too large.'],
  ])('a file with %s is refused in plain words', async (_name, text, words) => {
    await openList();
    await pick(text);
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.queryAllByText(/43\.418|89\.745/)).toEqual([]);
    await press('Close');
    expect(rows()).toHaveLength(3);
  });

  test('nothing chosen changes nothing, and a picker that fails says so', async () => {
    mockPick.mockResolvedValue({ canceled: true, assets: null });
    await openList();
    await press('Open GPX file');
    expect(rows()).toHaveLength(3);
    mockPick.mockRejectedValue(new Error('x'));
    await press('Open GPX file');
    expect(screen.getByText('The file cannot be read.')).toBeTruthy();
  });
});

describe('from another app', () => {
  const receive = async (url: string) => {
    await act(async () => onUrl?.({ url }));
    await tick();
  };

  test('Android: opened, or shared, up to a limit', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockForeign.mockResolvedValue(gpx(track(120)));
    await render(<App />);
    await tick();
    await receive('mkfa://something-else');
    expect(screen.queryByText('GPX file')).toBeNull();
    await receive('content://files/1');
    expect(mockForeign).toHaveBeenLastCalledWith('content://files/1', MAX_FILE_BYTES);
    expect(screen.getByText('1.20 km')).toBeTruthy();
    // Another one while the first is on the screen.
    mockForeign.mockResolvedValue(null);
    mockShared = [{ value: 'a text' }, { value: 'content://files/2' }];
    await receive('mkfa://expo-sharing');
    expect(mockForeign).toHaveBeenLastCalledWith('content://files/2', MAX_FILE_BYTES);
    expect(screen.getByText('The file is too large.')).toBeTruthy();
    expect(mockShared).toEqual([]);
  });

  test('iOS: only copies in the inbox of the app, which are removed', async () => {
    mockDisk.set('file:///data/Documents/Inbox/x.gpx', gpx(track(120)));
    mockDisk.set('file:///data/Library/secret', 'x');
    await render(<App />);
    await tick();
    await receive('file:///data/Library/secret');
    expect(screen.queryByText('GPX file')).toBeNull();
    await receive('file:///data/Documents/Inbox/x.gpx');
    expect(screen.getByText('1.20 km')).toBeTruthy();
    expect([...mockDisk.keys()]).toEqual(['file:///data/Library/secret']);
  });
});

describe('conversion', () => {
  beforeEach(() => jest.useRealTimers());
  const read = (text: string) =>
    preview(
      { read: async () => text },
      () => undefined,
      () => false,
    );

  test('a file with a point every 150 s is connected, in the preview, the list and an export', async () => {
    const source = createExamples();
    const found = await read(gpx(track(600, 30)));
    expect(found?.points).toBe(21);
    const [id = 0] = await source.add(found?.recordings ?? []);
    const summary = await summarize(source, id);
    // 600 steps of 10 m, placed with GeographicLib; distance() is held to 1 mm a step.
    expect(Math.abs((summary?.distance ?? NaN) - 6000)).toBeLessThan(0.021);
    expect(summary?.distance).toBe(found?.distance);
    expect(summary?.duration).toBe(3_000_000);

    let text = '';
    const recording = await source.find(id);
    if (!recording) throw new Error('not added');
    const contents = await writeRecording(
      source,
      recording,
      'gpx',
      async (more) => {
        text += more;
      },
      () => false,
    );
    expect(contents).toEqual({ points: 21, elevations: true, times: [T0, T0 + 3_000_000] });
    expect((await read(text))?.distance).toBe(found?.distance);
  });

  const made = ({ legs, flaw }: Pick<Travelled, 'legs' | 'flaw'>) => {
    const { fixes } = travel({ legs, ...(flaw && { flaw }) }, { seed: 9, meter: unmeasured });
    const { tracks } = readGpx(gpx(trackOf(fixes)));
    // As they are in the file, with its precision.
    const stored = tracks.flatMap(({ segments }) =>
      segments.flat().map(({ lat, lon, time = NaN }) => ({ segment: 0, lat, lon, time })),
    );
    return { text: gpx(trackOf(fixes)), stored };
  };

  test('a walk without a ride is what the judgement makes of it, as always', async () => {
    const { text, stored } = made({ legs: LONG_WALK });
    const found = await read(text);
    const route = new JudgedRoute(Infinity);
    const points = [...route.add(stored).points, ...route.provisional().points];
    const whole = extendTrack(EMPTY_TRACK, points, Infinity);
    const places = (stretches: readonly (readonly { lat: number; lon: number }[])[]) =>
      stretches.map((stretch) => stretch.map(({ lat, lon }) => [lat, lon]));
    expect(places(found?.stretches ?? [])).toEqual(places(whole.stretches));
    expect(found?.distance).toBe(whole.distance);
    expect(found).toMatchObject({ kind: 'onFoot', rides: [], rideLines: [], unreliable: 0 });
  });

  test('a file without a reliable route has the numbers of the list, and no ride', async () => {
    const bad = ON_FOOT.find(({ name }) => name === 'walk with bad positions all the way');
    const { text, stored } = made(bad ?? { legs: [] });
    const found = await read(text);
    expect(found).toMatchObject({ kind: 'unreliable', rides: [], unreliable: 1 });
    const received = extendTrack(EMPTY_TRACK, stored, Infinity);
    expect(found?.distance).toBeCloseTo(received.distance, 6);
    const source = createExamples();
    const [id = 0] = await source.add(found?.recordings ?? []);
    expect((await summarize(source, id))?.distance).toBeCloseTo(found?.distance ?? NaN, 6);
  });

  test('stops when nobody waits any more', async () => {
    let asked = 0;
    const file = { read: async () => gpx(track(3000)) };
    expect(
      await preview(
        file,
        () => undefined,
        () => ++asked > 1,
      ),
    ).toBeUndefined();
  });

  test('added recordings keep their order and their fixes come in pages', async () => {
    const source = createExamples();
    const fixes = walk(0, 5000).map(({ time, lat, lon }) => ({ time, lat, lon }));
    const one = (from: number): ImportedRecording => ({
      startedAt: T0 + from,
      endedAt: T0 + from + 1,
      segments: [{ cause: 'IMPORT', startedAt: T0, endedAt: T0 + 1, fixes: 5000 }],
      fixes,
    });
    const ids = await source.add([one(0), one(5)]);
    expect(ids).toHaveLength(2);
    expect((await source.finished()).slice(-2).map(({ id }) => id)).toEqual([ids[1], ids[0]]);
    const times: number[] = [];
    let after = 0;
    for (;;) {
      const page = await source.fixes(ids[0] ?? 0, after);
      if (page.length === 0) break;
      expect(page.length).toBeLessThanOrEqual(2000);
      times.push(...page.map(({ time }) => time));
      after = page.at(-1)?.id ?? 0;
    }
    expect(times).toEqual(fixes.map(({ time }) => time));
  });
});
