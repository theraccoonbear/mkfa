import type { Fix, Recording } from '../modules/recorder';
import { writeRecording } from '../src/gpx/convert';
import { createExamples } from '../src/history/examples';
import { T0, walk } from './walk';

const recording: Recording = {
  id: 7,
  startedAt: T0 - 1234,
  endedAt: T0 + 90_000,
  segments: [
    { id: 11, cause: 'START', startedAt: T0 - 1234 },
    { id: 12, cause: 'RESTART', startedAt: T0 + 50_000, endedAt: T0 + 60_000 },
    { id: 15, cause: 'RESUME', startedAt: T0 + 80_000, endedAt: T0 + 90_000 },
  ],
};
/** Doubles with all their digits, a 32-bit float as Android gives it, absurd values and gaps. */
const more: Omit<Fix, 'id' | 'segment' | 'time' | 'lat' | 'lon'>[] = [
  { accuracy: 3.7899999618530273, altitude: 0.1 + 0.2, altitudeAccuracy: 1 / 3 },
  { accuracy: 4294967, speed: 312.928, speedAccuracy: 5e-324 },
  { altitude: -35.38290000000001, speed: 0 },
  {},
];
const fixes: Fix[] = walk(0, 90, 1, 1).map((fix, i) => ({
  ...fix,
  id: 100 + 3 * i,
  segment: i < 50 ? 11 : i < 80 ? 12 : 15,
  // Out of order and repeated, as received.
  time: i % 10 === 9 ? T0 - 5000 : fix.time,
  ...more[i % more.length],
}));

async function written(stored: readonly Fix[], page: number) {
  const parts: string[] = [];
  const source = {
    ...createExamples(),
    fixes: async (id: number, after: number) =>
      id === recording.id ? stored.filter((fix) => fix.id > after).slice(0, page) : [],
  };
  const contents = await writeRecording(
    source,
    recording,
    'json',
    async (text) => void parts.push(text),
    () => false,
  );
  return { contents, parts, file: JSON.parse(parts.join('')) };
}

test.each([1, 7, 90, 1000])('has exactly the stored fixes, read %s at a time', async (page) => {
  const { contents, parts, file } = await written(fixes, page);
  expect(file.fixes).toStrictEqual(fixes);
  expect(parts).toHaveLength(Math.ceil(fixes.length / page) + 1);
  expect(contents).toEqual({
    points: 90,
    elevations: false,
    times: [T0 - 5000, T0 + 88_000],
  });
});

test('says what wrote it, and has the segments with their causes and times', async () => {
  const { file } = await written(fixes, 50);
  expect(file).toStrictEqual({
    fixes,
    format: 'mkfa-recording',
    version: 1,
    app: { version: '0.0.0', commit: null },
    system: expect.stringMatching(/^(ios|android) \S+$/),
    startedAt: T0 - 1234,
    endedAt: T0 + 90_000,
    segments: [
      { id: 11, cause: 'START', startedAt: T0 - 1234, endedAt: null },
      { id: 12, cause: 'RESTART', startedAt: T0 + 50_000, endedAt: T0 + 60_000 },
      { id: 15, cause: 'RESUME', startedAt: T0 + 80_000, endedAt: T0 + 90_000 },
    ],
  });
});

test('is whole without a single fix', async () => {
  expect((await written([], 10)).file.fixes).toEqual([]);
});
