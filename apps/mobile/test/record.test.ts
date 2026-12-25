import type { Access, Recording } from '../modules/recorder';
import { blockerOf } from '../src/record/access';
import { elapsedMs, formatDuration } from '../src/record/elapsed';
import { chunks } from '../src/RouteMap';

jest.mock('@maplibre/maplibre-react-native', () => ({}));

const ready: Access = {
  location: 'precise',
  canAskAgain: true,
  hasReceiver: true,
  locationOn: true,
  notifications: true,
};

test.each<[Partial<Access>, boolean, string | undefined]>([
  [{}, false, undefined],
  [{ notifications: false }, true, undefined],
  [{ hasReceiver: false, location: 'none' }, false, 'noReceiver'],
  [{ location: 'none' }, false, 'ask'],
  [{ location: 'none' }, true, 'denied'],
  [{ location: 'none', canAskAgain: false }, false, 'denied'],
  [{ location: 'approximate' }, false, 'ask'],
  [{ location: 'approximate' }, true, 'approximate'],
  [{ location: 'approximate', canAskAgain: false }, false, 'approximate'],
  [{ locationOn: false }, false, 'locationOff'],
  [{ locationOn: false, location: 'none' }, false, 'ask'],
])('%j, asked: %s, is blocked by %s', (access, asked, expected) => {
  expect(blockerOf({ ...ready, ...access }, asked)).toBe(expected);
});

test('a location allowed for something else does not skip what a recording needs', () => {
  const quiet = { ...ready, notifications: false };
  expect(blockerOf(quiet, false, false)).toBe('ask');
  expect(blockerOf(quiet, true, false)).toBeUndefined();
  expect(blockerOf(quiet, false, true)).toBeUndefined();
  expect(blockerOf(ready, false, false)).toBeUndefined();
});

describe('elapsed time', () => {
  const recording = (
    segments: [startedAt: number, endedAt?: number][],
    endedAt?: number,
  ): Recording => ({
    id: 1,
    startedAt: 1000,
    ...(endedAt !== undefined && { endedAt }),
    segments: segments.map(([startedAt, end], id) => ({
      id,
      cause: id === 0 ? 'START' : 'RESUME',
      startedAt,
      ...(end !== undefined && { endedAt: end }),
    })),
  });

  test('runs until now while recording', () => {
    expect(elapsedMs(recording([[1000]]), 61_000)).toBe(60_000);
  });

  test('leaves pauses out', () => {
    expect(elapsedMs(recording([[1000, 11_000], [50_000]]), 55_000)).toBe(15_000);
    expect(elapsedMs(recording([[1000, 11_000]]), 99_000)).toBe(10_000);
  });

  test('counts an interruption', () => {
    expect(elapsedMs(recording([[1000], [31_000]]), 41_000)).toBe(40_000);
  });

  test('ends with the recording when that was cut off', () => {
    expect(elapsedMs(recording([[1000]], 21_000), 99_000)).toBe(20_000);
  });

  test('is never negative', () => {
    expect(elapsedMs(recording([[1000]]), 0)).toBe(0);
  });

  test.each([
    [0, '0:00:00'],
    [59_999, '0:00:59'],
    [3_600_000 + 2 * 60_000 + 3000, '1:02:03'],
    [100 * 3_600_000, '100:00:00'],
  ])('%s ms is written %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});

describe('the line on the map in pieces', () => {
  const line = (n: number) => Array.from({ length: n }, (_, i) => ({ lat: 0, lon: i / 1000 }));

  test('pieces share their end points and cover the stretch', () => {
    const pieces = chunks([line(1201)]).map(({ points }) => points);
    expect(pieces.map((points) => points.length)).toEqual([501, 501, 201]);
    expect(pieces[1]?.[0]).toEqual(pieces[0]?.at(-1));
    expect(pieces[2]?.[0]).toEqual(pieces[1]?.at(-1));
  });

  test('stretches are not connected, and a single point draws no line', () => {
    const [first, second] = [line(3), line(4)];
    expect(chunks([first, line(1), second]).map(({ points }) => points)).toEqual([first, second]);
  });

  test('a piece keeps its key while the track grows', () => {
    const keys = chunks([line(700)]).map(({ key }) => key);
    expect(
      chunks([line(1400), line(5)])
        .slice(0, 2)
        .map(({ key }) => key),
    ).toEqual(keys);
  });
});
