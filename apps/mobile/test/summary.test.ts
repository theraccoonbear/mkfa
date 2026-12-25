import type { Fix, Recording, Recordings } from '../modules/recorder';
import { createExamples } from '../src/history/examples';
import { SUMMARY_VERSION, summarize } from '../src/history/summary';
import { spokenDuration } from '../src/format';
import { T0, walk } from './walk';

const recording: Recording = {
  id: 1,
  startedAt: T0,
  endedAt: T0 + 300_000,
  segments: [
    { id: 1, cause: 'START', startedAt: T0, endedAt: T0 + 100_000 },
    { id: 2, cause: 'RESUME', startedAt: T0 + 200_000, endedAt: T0 + 300_000 },
  ],
};
const source = (fixes: readonly Fix[], page: number, found: Recording | null = recording) => ({
  ...createExamples(),
  find: async () => found,
  fixes: jest.fn<Promise<Fix[]>, [number, number]>(async (_, after) =>
    fixes.filter(({ id }) => id > after).slice(0, page),
  ),
});

test.each([1, 7, 1000])('distance and duration, read %s fixes at a time', async (page) => {
  // Two segments, and in the second one a gap of 40 s: 1,000 + 200 + 390 m.
  const fixes = [...walk(0, 101), ...walk(200, 221, 2), ...walk(261, 301, 2)];
  const summary = await summarize(source(fixes, page), 1);
  expect(summary?.version).toBe(SUMMARY_VERSION);
  // walk() places the fixes with GeographicLib; distance() is held to 1 mm a step.
  expect(Math.abs((summary?.distance ?? NaN) - 1590)).toBeLessThan(0.159);
  expect(summary?.duration).toBe(200_000);
});

test('a recording that is gone has no summary', async () => {
  expect(await summarize(source(walk(0, 5), 10, null), 1)).toBeUndefined();
});

test('stops between two reads', async () => {
  const from: Recordings & { fixes: jest.Mock } = source(walk(0, 50), 10);
  expect(await summarize(from, 1, () => from.fixes.mock.calls.length === 2)).toBeUndefined();
  expect(from.fixes).toHaveBeenCalledTimes(2);
});

describe('the version', () => {
  /** The version that the app has when packages/core behaves differently. */
  const versionWith = (change: (core: typeof import('@mkfa/core')) => object) => {
    let version = '';
    jest.isolateModules(() => {
      jest.doMock('@mkfa/core', () => {
        const core = jest.requireActual('@mkfa/core');
        return { ...core, ...change(core) };
      });
      version = jest.requireActual('../src/history/summary').SUMMARY_VERSION;
    });
    jest.dontMock('@mkfa/core');
    return version;
  };

  test('stays while the calculation does', () => {
    expect(versionWith(() => ({}))).toBe(SUMMARY_VERSION);
  });

  test.each<[string, (core: typeof import('@mkfa/core')) => object]>([
    [
      'distances',
      ({ extendTrack }) => ({
        extendTrack: (...args: Parameters<typeof extendTrack>) => {
          const track = extendTrack(...args);
          return { ...track, distance: track.distance * 1.000001 };
        },
      }),
    ],
    [
      'segments',
      ({ extendTrack }) => ({
        extendTrack: (
          track: Parameters<typeof extendTrack>[0],
          points: Parameters<typeof extendTrack>[1],
        ) =>
          extendTrack(
            track,
            [...points].map((point) => ({ ...point, segment: 1 })),
          ),
      }),
    ],
    [
      'gaps',
      ({ extendTrack }) => ({
        // Times half as far apart: gaps of up to 30 s are bridged.
        extendTrack: (
          track: Parameters<typeof extendTrack>[0],
          points: Parameters<typeof extendTrack>[1],
        ) =>
          extendTrack(
            track,
            [...points].map((point) => ({ ...point, time: point.time / 2 })),
          ),
      }),
    ],
  ])('changes with the treatment of %s', (_, change) => {
    expect(versionWith(change)).not.toBe(SUMMARY_VERSION);
  });
});

test.each([
  [0, '0 seconds'],
  [1000, '1 second'],
  [60_000, '1 minute'],
  [3_600_000, '1 hour'],
  [2 * 3_600_000 + 5 * 60_000 + 59_000, '2 hours 5 minutes'],
])('%s ms is spoken as %s', (ms, text) => {
  expect(spokenDuration(ms)).toBe(text);
});
