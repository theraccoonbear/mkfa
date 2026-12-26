import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import geodesic from 'geographiclib-geodesic';
import type { Recorder } from '../modules/recorder';
import { givesSeaLevel, timeOf, toFix } from '../modules/recorder/src/browser/position';
import { createBrowserRecorder } from '../modules/recorder/src/browser/recorder';
import { createStore } from '../modules/recorder/src/browser/store';
import { summarize } from '../src/history/summary';
import { T0, walk } from './walk';

/** What the tabs of one browser share. */
let factory: IDBFactory;
let held: Set<string>;
let now: number;

beforeEach(() => {
  globalThis.IDBKeyRange = IDBKeyRange;
  factory = new IDBFactory();
  held = new Set();
  now = T0;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => jest.restoreAllMocks());

const UNKNOWN = {
  altitude: null,
  altitudeAccuracy: null,
  heading: null,
  speed: null,
  accuracy: 5,
};

/** A page that is open in the browser. `close` ends it without a word, like a crash. */
function openTab({ vendor = 'Google Inc.', name = 'mkfa/', wakeLock = true } = {}) {
  let watch: [PositionCallback, PositionErrorCallback] | undefined;
  let visible: (() => void) | undefined;
  let permission: PermissionState = 'prompt';
  let open = true;
  const mine: string[] = [];
  const screenLock = { release: jest.fn(async () => undefined), onrelease: () => undefined };
  const geolocation = {
    watchPosition: jest.fn((success: PositionCallback, failure: PositionErrorCallback) => {
      watch = [success, failure];
      return 1;
    }),
    clearWatch: jest.fn(() => {
      watch = undefined;
    }),
    getCurrentPosition: jest.fn((success: PositionCallback, failure: PositionErrorCallback) => {
      if (permission === 'denied') failure({ code: 1 } as GeolocationPositionError);
      else {
        permission = 'granted';
        success({} as GeolocationPosition);
      }
    }),
  };
  const navigator = {
    vendor,
    userAgent: '',
    geolocation,
    permissions: { query: async () => ({ state: permission }) },
    locks: {
      query: async () => ({ held: [...held].map((lock) => ({ name: lock })) }),
      request: async (lock: string, _: object, work: (lock: object | null) => Promise<void>) => {
        if (held.has(lock)) return work(null);
        held.add(lock);
        mine.push(lock);
        await work({});
        held.delete(lock);
      },
    },
    ...(wakeLock && { wakeLock: { request: jest.fn(async () => screenLock) } }),
  };
  const document = {
    visibilityState: 'visible',
    addEventListener: (_: string, listener: () => void) => (visible = listener),
    removeEventListener: () => (visible = undefined),
  };
  const recorder: Recorder = createBrowserRecorder(
    createStore(factory, name),
    name,
    navigator as unknown as Navigator,
    document as unknown as Document,
  );
  /** Lets what was started without waiting reach the database. */
  const settle = async () => {
    await recorder.finished();
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  return {
    recorder,
    navigator,
    screenLock,
    settle,
    deny: () => (permission = 'denied'),
    /** Gives a position; nothing arrives in a tab that is closed or not watching. */
    async give(coords: object, timestamp = now) {
      if (open) watch?.[0]({ coords: { ...UNKNOWN, ...coords }, timestamp } as GeolocationPosition);
      await settle();
    },
    async fail(code: number) {
      watch?.[1]({ code } as GeolocationPositionError);
      await settle();
    },
    async comeBack() {
      visible?.();
      await settle();
    },
    close() {
      open = false;
      mine.forEach((lock) => held.delete(lock));
    },
  };
}
type Tab = ReturnType<typeof openTab>;

/** Walks at 2 m/s from one second to another. */
async function go(tab: Tab, from: number, to: number) {
  for (const { lat, lon, time } of walk(from, to, 1, 1, 2)) {
    now = time;
    await tab.give({ latitude: lat, longitude: lon });
  }
}
const allFixes = (recorder: Recorder, id: number) => recorder.fixes(id, 0);

test('a walk with a pause is in the history, with the distance of GeographicLib', async () => {
  const tab = openTab();
  const { recorder } = tab;
  await recorder.start();
  await go(tab, 0, 6);
  await recorder.pause();
  expect((await recorder.state()).status).toBe('paused');
  await tab.give({ latitude: 0, longitude: 0 });
  now = T0 + 100_000;
  await recorder.resume();
  await go(tab, 100, 104);
  const id = await recorder.stop();
  expect(id).toBe(1);
  expect(await recorder.state()).toEqual({ status: 'idle' });

  const fixes = await allFixes(recorder, 1);
  expect(fixes.map((fix) => [fix.id, fix.segment, fix.time])).toEqual(
    [0, 1, 2, 3, 4, 5, 100, 101, 102, 103].map((s, i) => [i + 1, s < 100 ? 1 : 2, T0 + s * 1000]),
  );
  const [first, sixth, , , , last] = [fixes[0], fixes[5], 0, 0, 0, fixes[9]];
  const metres = (a = first, b = sixth) =>
    geodesic.Geodesic.WGS84.Inverse(a?.lat ?? 0, a?.lon ?? 0, b?.lat ?? 0, b?.lon ?? 0).s12 ?? NaN;
  const summary = await summarize(recorder, 1);
  expect(summary?.distance).toBeCloseTo(metres() + metres(fixes[6], last), 2);
  expect(summary?.duration).toBe(5000 + 3000);

  if (summary) await recorder.saveSummary(1, summary);
  expect(await recorder.finished()).toEqual([
    { id: 1, startedAt: T0, endedAt: T0 + 103_000, summary },
  ]);
});

test('a first position from before the segment is not stored', async () => {
  const tab = openTab();
  const { recorder } = tab;
  const old = { latitude: 43.5, longitude: -89.5 };
  await recorder.start();
  now = T0 + 100;
  await tab.give(old, T0 - 3000);
  expect(await allFixes(recorder, 1)).toEqual([]);
  // Nothing has been recorded, so the silence is counted from the start.
  now = T0 + 16_000;
  expect((await recorder.state()).problem).toBe('noPosition');
  await go(tab, 20, 30);
  await recorder.pause();
  now = T0 + 100_000;
  await recorder.resume();
  await tab.give(old, T0 + 99_000);
  await go(tab, 100, 110);
  const id = await recorder.stop();

  const fixes = await allFixes(recorder, 1);
  expect(fixes.map(({ time }) => (time - T0) / 1000)).toEqual([
    ...Array.from({ length: 10 }, (_, i) => 20 + i),
    ...Array.from({ length: 10 }, (_, i) => 100 + i),
  ]);
  expect(id).toBe(1);
});

test('a receiver whose clock is behind that of the device costs one position a segment', async () => {
  const tab = openTab();
  const { recorder } = tab;
  await recorder.start();
  for (const { lat, lon, time } of walk(0, 6, 1, 1, 2)) {
    now = time;
    await tab.give({ latitude: lat, longitude: lon }, time - 120_000);
  }
  await recorder.stop();
  expect((await allFixes(recorder, 1)).map(({ time }) => time - T0)).toEqual(
    [1, 2, 3, 4, 5].map((s) => s * 1000 - 120_000),
  );
});

test('a page that is closed leaves an interrupted recording, which can go on', async () => {
  const before = openTab();
  await before.recorder.start();
  await go(before, 0, 4);
  before.close();

  const tab = openTab();
  const { recorder } = tab;
  expect((await recorder.state()).status).toBe('interrupted');
  expect(await allFixes(recorder, 1)).toHaveLength(4);
  await expect(recorder.start()).rejects.toThrow();
  expect(held.size).toBe(0);
  now = T0 + 60_000;
  await recorder.resume();
  await go(tab, 60, 63);
  await recorder.stop();
  expect((await recorder.find(1))?.segments).toMatchObject([
    { id: 1, cause: 'START', startedAt: T0 },
    { id: 2, cause: 'RESUME', startedAt: T0 + 60_000, endedAt: T0 + 62_000 },
  ]);
  expect((await summarize(recorder, 1))?.distance).toBeCloseTo(6 + 4, 2);
});

test('an interrupted recording that is stopped ends with its last fix', async () => {
  const before = openTab();
  await before.recorder.start();
  await go(before, 0, 4);
  before.close();
  now = T0 + 9_000_000;
  const { recorder } = openTab();
  await recorder.stop();
  expect(await recorder.finished()).toEqual([{ id: 1, startedAt: T0, endedAt: T0 + 3000 }]);
});

test('two tabs do not record at once', async () => {
  const [one, two] = [openTab(), openTab()];
  await one.recorder.start();
  await go(one, 0, 3);
  expect(await two.recorder.state()).toMatchObject({ status: 'recording', elsewhere: true });
  expect(await one.recorder.state()).not.toHaveProperty('elsewhere');
  for (const act of ['start', 'resume', 'pause', 'stop'] as const) {
    await expect(two.recorder[act]()).rejects.toThrow();
  }
  expect((await one.recorder.state()).status).toBe('recording');
  // Paused in one, it can go on in the other.
  await one.recorder.pause();
  await two.recorder.resume();
  expect(await one.recorder.state()).toMatchObject({ status: 'recording', elsewhere: true });
});

test('a preview has other recordings than the live page', async () => {
  const live = openTab({ name: 'mkfa/mkfa/' });
  const preview = openTab({ name: 'mkfa/mkfa/pr-1/' });
  await live.recorder.start();
  expect(await preview.recorder.state()).toEqual({ status: 'idle' });
  await preview.recorder.start();
});

test('a recording without a position is not kept', async () => {
  const { recorder } = openTab();
  await recorder.start();
  expect(await recorder.stop()).toBeNull();
  expect(await recorder.finished()).toEqual([]);
});

test('an unfinished recording cannot be removed; a finished one goes with its fixes', async () => {
  const tab = openTab();
  const { recorder } = tab;
  await recorder.start();
  await go(tab, 0, 3);
  await expect(recorder.remove(1)).rejects.toThrow('unfinished');
  await recorder.stop();
  await recorder.start();
  await go(tab, 3, 5);
  await recorder.remove(1);
  expect(await recorder.find(1)).toBeNull();
  expect(await allFixes(recorder, 1)).toEqual([]);
  expect(await allFixes(recorder, 2)).toHaveLength(2);
  await recorder.saveSummary(1, { version: 'x', distance: 1, duration: 1 });
  expect(await recorder.finished()).toEqual([]);
});

test('adds recordings from a file, all or none, beside one that is running', async () => {
  const tab = openTab();
  const { recorder } = tab;
  await recorder.start();
  await go(tab, 0, 2);
  const fixes = walk(0, 3, 1, 1, 2).map(({ time, lat, lon }, i) => ({
    time: time - 86_400_000,
    lat,
    lon,
    ...(i === 1 && { altitude: 250 }),
  }));
  const day = T0 - 86_400_000;
  const imported = {
    startedAt: day,
    endedAt: day + 2000,
    segments: [
      { cause: 'IMPORT' as const, startedAt: day, endedAt: day + 1000, fixes: 2 },
      { cause: 'IMPORT' as const, startedAt: day + 2000, endedAt: day + 2000, fixes: 1 },
    ],
    fixes,
  };
  expect(await recorder.add([imported, imported])).toEqual([2, 3]);
  expect(await recorder.find(2)).toMatchObject({ imported: true, endedAt: day + 2000 });
  expect(await allFixes(recorder, 3)).toEqual(
    fixes.map((fix, i) => ({ ...fix, id: i + 1, segment: i < 2 ? 1 : 2 })),
  );
  await expect(
    recorder.add([imported, { ...imported, startedAt: (() => 0) as unknown as number }]),
  ).rejects.toThrow();
  expect(await recorder.finished()).toHaveLength(2);
  await go(tab, 2, 3);
  expect(await allFixes(recorder, 1)).toHaveLength(3);
  expect(await recorder.find(1)).not.toHaveProperty('imported');
});

test('says when no position arrives, and asks again', async () => {
  const tab = openTab();
  const { recorder } = tab;
  await recorder.start();
  expect(await recorder.state()).not.toHaveProperty('problem');
  now += 16_000;
  expect((await recorder.state()).problem).toBe('noPosition');
  await go(tab, 20, 21);
  expect(await recorder.state()).not.toHaveProperty('problem');
  // Timed out: the browser goes on by itself.
  await tab.fail(3);
  expect((await recorder.state()).problem).toBe('noPosition');
  await tab.fail(1);
  expect((await recorder.state()).problem).toBe('denied');
  // The page was hidden: some browsers do not go on by themselves.
  await tab.comeBack();
  expect(tab.navigator.geolocation.watchPosition).toHaveBeenCalledTimes(2);
  await go(tab, 25, 26);
  expect(await recorder.state()).not.toHaveProperty('problem');
  await recorder.stop();
});

test('repeated errors lead to one new attempt, and to none after Pause', async () => {
  const tab = openTab();
  const { watchPosition } = tab.navigator.geolocation;
  await tab.recorder.start();
  await tab.settle();
  const timers = new Map<number, () => void>();
  let count = 0;
  jest.spyOn(globalThis, 'setTimeout').mockImplementation(((work: () => void, ms?: number) => {
    if (ms !== 5000) return setImmediate(work);
    timers.set(++count, work);
    return count;
  }) as typeof setTimeout);
  jest.spyOn(globalThis, 'clearTimeout').mockImplementation((id) => {
    timers.delete(id as unknown as number);
  });
  await tab.fail(2);
  await tab.fail(2);
  expect(timers.size).toBe(1);
  timers.forEach((work) => work());
  expect(watchPosition).toHaveBeenCalledTimes(2);
  await tab.fail(2);
  const late = [...timers.values()];
  await tab.recorder.pause();
  expect(timers.size).toBe(0);
  late.forEach((work) => work());
  expect(watchPosition).toHaveBeenCalledTimes(2);
});

test('a full storage is reported until a fix is stored again', async () => {
  const tab = openTab();
  const { recorder } = tab;
  await recorder.start();
  const add = jest.spyOn(jest.requireActual('fake-indexeddb').IDBObjectStore.prototype, 'add');
  add.mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  await go(tab, 0, 1);
  expect(await recorder.state()).toMatchObject({ status: 'recording', problem: 'storage' });
  add.mockRestore();
  await go(tab, 1, 2);
  expect(await recorder.state()).not.toHaveProperty('problem');
  expect(await allFixes(recorder, 1)).toHaveLength(1);
});

test('a browser that refuses storage fails, and does not keep the lock', async () => {
  jest.spyOn(factory, 'open').mockImplementation(() => {
    throw new DOMException('no', 'SecurityError');
  });
  const { recorder } = openTab();
  await expect(recorder.state()).rejects.toThrow();
  await expect(recorder.start()).rejects.toThrow();
  expect(held.size).toBe(0);
});

test('keeps the screen on while recording, or says that it cannot', async () => {
  const tab = openTab();
  await tab.recorder.start();
  await tab.settle();
  expect(await tab.recorder.state()).not.toHaveProperty('screenMayTurnOff');
  await tab.recorder.pause();
  expect(tab.screenLock.release).toHaveBeenCalledTimes(1);

  const other = openTab({ wakeLock: false });
  await other.recorder.resume();
  await other.settle();
  expect((await other.recorder.state()).screenMayTurnOff).toBe(true);
});

test('asks for the permission, and knows a refusal', async () => {
  const tab = openTab();
  const { recorder } = tab;
  expect(await recorder.access()).toMatchObject({ location: 'none', canAskAgain: true });
  expect(await recorder.requestAccess()).toMatchObject({ location: 'precise' });
  tab.deny();
  expect(await recorder.access()).toMatchObject({ location: 'none', canAskAgain: false });
  expect(await recorder.requestAccess()).toMatchObject({ location: 'none', canAskAgain: false });
});

describe('a position', () => {
  const at = { latitude: 43.418, longitude: -89.745, ...UNKNOWN };
  const position = (coords: object) => ({ coords: { ...at, ...coords }, timestamp: T0 });

  test('leaves out what the browser does not give', () => {
    const { time, lat, lon } = { time: T0, lat: 43.418, lon: -89.745 };
    expect(toFix(position({}), T0, undefined)).toEqual({ time, lat, lon, accuracy: 5 });
    expect(
      toFix(position({ altitude: 0, altitudeAccuracy: -1, speed: -1 }), T0, undefined),
    ).toEqual({ time, lat, lon, accuracy: 5 });
    expect(
      toFix(position({ altitude: 250.5, altitudeAccuracy: 3, speed: 1.4 }), T0, undefined),
    ).toEqual({ time, lat, lon, accuracy: 5, altitude: 250.5, altitudeAccuracy: 3, speed: 1.4 });
  });

  test('has its altitude above the ellipsoid, also from a browser that counts from the sea', () => {
    const coords = { altitude: 300, altitudeAccuracy: 3 };
    expect(toFix(position(coords), T0, { height: () => -34 })).toMatchObject({ altitude: 266 });
    // Without the geoid the altitude would be wrong by its height.
    expect(toFix(position(coords), T0, null)).toEqual({
      time: T0,
      lat: 43.418,
      lon: -89.745,
      accuracy: 5,
    });
  });

  test.each([
    ['Apple Computer, Inc.', 'Version/26.0 Safari/605.1.15', true],
    ['Apple Computer, Inc.', '(iPhone) CriOS/140.0 Safari/604.1', true],
    ['', '(Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0', true],
    ['', '(Android 16; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0', false],
    ['Google Inc.', '(Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36', false],
    ['Google Inc.', '(Linux; Android 10; K) Chrome/140.0 Mobile Safari/537.36', false],
  ])('%s %s counts from the sea: %s', (vendor, userAgent, expected) => {
    expect(givesSeaLevel({ vendor, userAgent })).toBe(expected);
  });

  test('has its own time, in the epoch of Unix', () => {
    expect(timeOf(T0 - 1234.4, T0)).toBe(T0 - 1234);
    expect(timeOf(T0 - Date.UTC(2001, 0, 1), T0)).toBe(T0);
    // Microseconds, or the time since the page was opened.
    expect(timeOf(T0 * 1000, T0)).toBe(T0);
    expect(timeOf(5000, T0)).toBe(T0);
  });
});
