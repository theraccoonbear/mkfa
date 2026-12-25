import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  EMPTY_TRACK,
  extendTrack,
  fixCount,
  GpxError,
  isFixPiece,
  isSyncedRecording,
  loadGeoid,
  MAX_GPX_RECORDINGS,
  MAX_SEGMENTS,
  readGpx,
  readGpxInSteps,
  recordingsFrom,
  recordingWriter,
  toPiece,
  type GpxRecordings,
  type ImportedRecording,
  type RecordedFix,
  type SegmentedPoint,
} from '../src/index.ts';
import { destination, START, START_TIME } from './track.ts';
import { schemaErrors } from './xmllint.ts';

const geoid = await loadGeoid();

type Recorded = RecordedFix & SegmentedPoint;

function write(...pages: readonly Recorded[][]) {
  const writer = recordingWriter(geoid);
  const text = pages.map((page) => writer.add(page)).join('') + writer.end();
  return { text, points: writer.points, elevations: writer.elevations, times: writer.times };
}

function made(text: string): GpxRecordings {
  const result = recordingsFrom(readGpx(text), geoid);
  if (typeof result === 'string') throw new Error(result);
  return result;
}

const only = ({ recordings }: GpxRecordings): ImportedRecording => {
  expect(recordings).toHaveLength(1);
  return recordings[0] as ImportedRecording;
};

const gpxFile = (content: string) =>
  `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test">${content}</gpx>`;
const at = (seconds: number) => new Date(START_TIME + seconds * 1000).toISOString();
const point = (content = '', lat = 43.418, lon = -89.745) =>
  `<trkpt lat="${lat}" lon="${lon}">${content}</trkpt>`;
const timed = (seconds: number) => point(`<time>${at(seconds)}</time>`);
const segment = (...points: string[]) => `<trkseg>${points.join('')}</trkseg>`;
const track = (...segments: string[]) => `<trk>${segments.join('')}</trk>`;

/** With every field the recorder stores, some fixes without some, and a pause. */
const walk: Recorded[] = Array.from({ length: 50 }, (_, i) => ({
  ...destination(START, 60, i * 1.37),
  time: START_TIME + i * 1000 + (i % 7) * 13 + (i >= 30 ? 600_000 : 0),
  segment: i < 30 ? 4 : 5,
  accuracy: 3.79,
  ...(i % 11 !== 0 && { altitude: 251.3 + Math.sin(i) * 7, altitudeAccuracy: 2.5 }),
  speed: 1.37,
  speedAccuracy: 0.4,
}));

describe('a recording that is exported and imported', () => {
  const { text, points, elevations, times } = write(
    walk.slice(0, 17),
    walk.slice(17, 41),
    walk.slice(41),
  );
  const recording = only(made(text));

  test('is a valid GPX 1.1 file in between', async () => {
    expect(await schemaErrors(text)).toEqual([]);
    expect(points).toBe(walk.length);
    expect(elevations).toBe(true);
    expect(times).toEqual([walk[0]?.time, walk.at(-1)?.time]);
  });

  test('has the same positions and times to the last digit', () => {
    expect(recording.fixes.map(({ lat, lon, time }) => ({ lat, lon, time }))).toEqual(
      walk.map(({ lat, lon, time }) => ({ lat, lon, time })),
    );
  });

  // The file has elevations rounded to 0.01 m, and the sea level at the same position
  // is subtracted and added again; 1e-9 m is far above the error of doubles below 1e4.
  test('has the same altitudes to half a centimetre, and none where there was none', () => {
    for (const [i, { altitude }] of recording.fixes.entries()) {
      const before = walk[i]?.altitude;
      if (before === undefined) expect(altitude).toBeUndefined();
      else expect(Math.abs((altitude ?? NaN) - before)).toBeLessThanOrEqual(0.005 + 1e-9);
    }
  });

  test('has the same segments, which last from the first fix to the last', () => {
    const time = (i: number) => walk[i]?.time;
    expect(recording.segments).toEqual([
      { cause: 'IMPORT', startedAt: time(0), endedAt: time(29), fixes: 30 },
      { cause: 'IMPORT', startedAt: time(30), endedAt: time(49), fixes: 20 },
    ]);
    expect(recording.startedAt).toBe(time(0));
    expect(recording.endedAt).toBe(time(49));
  });

  test('has lost what GPX 1.1 has no element for', () => {
    expect(text).not.toMatch(/accuracy|speed|hdop|extensions/);
    expect(Object.keys(recording.fixes[1] ?? {}).sort()).toEqual([
      'altitude',
      'lat',
      'lon',
      'time',
    ]);
  });

  test('can be uploaded (ADR-1043)', () => {
    const { startedAt, endedAt, segments, fixes } = recording;
    expect(isSyncedRecording({ startedAt, endedAt, segments })).toBe(true);
    expect(fixCount(segments)).toBe(fixes.length);
    expect(isFixPiece(toPiece(fixes))).toBe(true);
  });
});

/** Positions and EGM2008 heights published with GeographicLib: see fixtures/README.md. */
const published = readFileSync(new URL('fixtures/egm2008.txt', import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => line.split(' ').map(Number) as [number, number, number]);

// The grid is within 4 m of the published heights everywhere (ADR-1036).
describe('sea level by GeographicLib', () => {
  const places = published.filter((_, i) => i % 40 === 0);

  test('is subtracted from an altitude in the file', () => {
    const { text } = write(
      places.map(([lat, lon], i) => ({ lat, lon, altitude: 1000, time: i * 1000, segment: 1 })),
    );
    const elevations = [...text.matchAll(/<ele>(.*?)<\/ele>/g)].map(([, ele]) => Number(ele));
    expect(elevations).toHaveLength(places.length);
    for (const [i, [, , height]] of places.entries()) {
      expect(Math.abs((elevations[i] ?? NaN) - (1000 - height))).toBeLessThan(4);
    }
  });

  test('is added to an elevation from a file', () => {
    const { fixes } = only(
      made(
        gpxFile(
          track(
            segment(
              ...places.map(([lat, lon], i) =>
                point(`<ele>1000</ele><time>${at(i)}</time>`, lat, lon),
              ),
            ),
          ),
        ),
      ),
    );
    for (const [i, [, , height]] of places.entries()) {
      expect(Math.abs((fixes[i]?.altitude ?? NaN) - (1000 + height))).toBeLessThan(4);
    }
  });
});

describe('gaps', () => {
  const second = (seconds: number, from = 1) => ({
    ...destination(START, 60, seconds * 2),
    time: START_TIME + seconds * 1000,
    segment: from,
  });
  /** Signal lost for 60 s, and once for exactly the 15 s that are still connected (ADR-1005). */
  const lost = [0, 1, 16, 76, 77].map((seconds) => second(seconds));
  const recorded = extendTrack(EMPTY_TRACK, lost);
  const cut = write(lost).text;

  const again = (text: string) => {
    const { segments, fixes } = only(made(text));
    const numbers = segments.flatMap(({ fixes: count }, i) => Array<number>(count).fill(i));
    return extendTrack(
      EMPTY_TRACK,
      fixes.map((fix, i) => ({ ...fix, segment: numbers[i] ?? NaN })),
      Infinity,
    );
  };

  test('end a track segment, so that no program draws a line across', () => {
    expect(made(cut).recordings[0]?.segments.map(({ fixes }) => fixes)).toEqual([3, 2]);
  });

  test('are the same after export and import, and so is the distance', () => {
    const imported = again(cut);
    expect(imported.stretches.map(({ length }) => length)).toEqual([3, 2]);
    // 16 s and 1 s at 2 m/s, placed with GeographicLib; distance() is held to 1 mm a step.
    expect(Math.abs(imported.distance - 34)).toBeLessThan(0.003);
    expect(imported.distance).toBe(recorded.distance);
  });

  test('of a recording from a file are bridged, there and in the next export', () => {
    const sparse = gpxFile(track(segment(timed(0), timed(30), timed(600))));
    expect(again(sparse).stretches.map(({ length }) => length)).toEqual([3]);
    const writer = recordingWriter(geoid, Infinity);
    const { fixes } = only(made(sparse));
    const text = writer.add(fixes.map((fix) => ({ ...fix, segment: 1 }))) + writer.end();
    expect(again(text).stretches.map(({ length }) => length)).toEqual([3]);
  });
});

describe('export', () => {
  test('leaves out what GPX cannot hold and does not begin a segment for it', async () => {
    const { text, points } = write([
      { lat: 91, lon: 0, time: START_TIME, segment: 1 },
      { ...START, time: START_TIME, segment: 2 },
      { ...START, time: NaN, segment: 3 },
      { lat: 0, lon: 180, time: START_TIME, segment: 4 },
    ]);
    expect(points).toBe(2);
    expect(text.match(/<trkseg>/g)).toHaveLength(2);
    expect(text).toContain('lon="-180"');
    expect(await schemaErrors(text)).toEqual([]);
  });

  test('of nothing is still a valid file', async () => {
    const { text, ...rest } = write();
    expect(rest).toEqual({ points: 0, elevations: false, times: undefined });
    expect(await schemaErrors(text)).toEqual([]);
  });

  test('says nothing about the app but its name', () => {
    expect(write(walk).text.split('\n').slice(0, 3)).toEqual([
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="mkfa">',
      '<trk>',
    ]);
  });
});

describe('import', () => {
  test('makes a recording of each track that has points', () => {
    const { recordings } = made(
      gpxFile(
        track(segment(timed(100), timed(101))) +
          track(segment()) +
          track(segment(timed(5), timed(9))),
      ),
    );
    expect(recordings.map(({ startedAt, endedAt }) => [startedAt, endedAt])).toEqual([
      [START_TIME + 100_000, START_TIME + 101_000],
      [START_TIME + 5000, START_TIME + 9000],
    ]);
  });

  test('leaves out points without a time, or with one before 1970, and counts them', () => {
    const { recordings, withoutTime } = made(
      gpxFile(
        track(
          segment(point()),
          segment(timed(1), point('<ele>3</ele>'), timed(3)),
          segment(point('<time>1969-12-31T23:59:59Z</time>')),
        ),
      ),
    );
    expect(withoutTime).toBe(3);
    expect(recordings[0]?.fixes.map(({ time }) => time)).toEqual([
      START_TIME + 1000,
      START_TIME + 3000,
    ]);
    expect(recordings[0]?.segments).toEqual([
      { cause: 'IMPORT', startedAt: START_TIME + 1000, endedAt: START_TIME + 3000, fixes: 2 },
    ]);
  });

  test('keeps points in the order of the file, from the earliest time to the latest', () => {
    const recording = only(made(gpxFile(track(segment(timed(20), timed(10), timed(15))))));
    expect(recording.fixes.map(({ time }) => (time - START_TIME) / 1000)).toEqual([20, 10, 15]);
    expect(recording.startedAt).toBe(START_TIME + 10_000);
    expect(recording.endedAt).toBe(START_TIME + 20_000);
  });

  test('keeps a time in the future', () => {
    const recording = only(
      made(gpxFile(track(segment(point('<time>2999-01-01T00:00:00Z</time>'))))),
    );
    expect(recording.startedAt).toBe(Date.UTC(2999, 0));
  });

  test('gives no altitude for an elevation that no backend would take', () => {
    const { fixes } = only(
      made(gpxFile(track(segment(point(`<ele>1e300</ele><time>${at(0)}</time>`))))),
    );
    expect(fixes).toEqual([{ ...START, time: START_TIME }]);
  });

  test.each([
    ['nothing', '', 'noTrack'],
    ['only a waypoint', `<wpt lat="1" lon="1"><time>${at(0)}</time></wpt>`, 'noTrack'],
    ['only a planned route', '<rte><rtept lat="1" lon="1"/></rte>', 'noTrack'],
    ['an empty track', track(segment()), 'noTrack'],
    ['a track without times', track(segment(point(), point())), 'noTimes'],
    ['too many tracks', track(segment(timed(0))).repeat(MAX_GPX_RECORDINGS + 1), 'manyTracks'],
    ['too many segments', track(segment(timed(0)).repeat(MAX_SEGMENTS + 1)), 'manySegments'],
  ])('of %s is refused', (_name, content, obstacle) => {
    expect(recordingsFrom(readGpx(gpxFile(content)), geoid)).toBe(obstacle);
  });
});

describe('a file that is not read', () => {
  const faultOf = (text: string) => {
    try {
      readGpx(text);
    } catch (error) {
      if (error instanceof GpxError) return [error.fault, error.line];
    }
    return undefined;
  };

  test.each([
    ['a text', 'hello', 'foreign', 1],
    ['an empty file', '', 'foreign', 1],
    ['another XML file', '<html/>', 'foreign', 1],
    ['a DOCTYPE', '<!DOCTYPE gpx><gpx/>', 'foreign', 1],
    ['GPX 1.0', '<gpx xmlns="http://www.topografix.com/GPX/1/0" version="1.0"/>', 'version', 1],
    ['a file that was cut off', gpxFile('\n\n<trk>').slice(0, -6), 'damaged', 3],
    ['a position off the globe', gpxFile(track(segment('\n' + point('', 91)))), 'damaged', 2],
  ])('says why: %s', (_name, text, fault, line) => {
    expect(faultOf(text)).toEqual([fault, line]);
  });
});

test('reading in steps gives the same, with growing progress', () => {
  const text = gpxFile(track(segment(...Array.from({ length: 5000 }, (_, i) => timed(i)))));
  const steps = readGpxInSteps(text);
  const progress: number[] = [];
  let step = steps.next();
  for (; !step.done; step = steps.next()) progress.push(step.value);
  expect(step.value).toEqual(readGpx(text));
  expect(progress.length).toBeGreaterThan(50);
  expect(progress).toEqual([...progress].sort((a, b) => a - b));
  expect(progress.every((share) => share >= 0 && share < 1)).toBe(true);
});

test('a character of two halves may lie on the border of two steps', () => {
  for (const shift of [0, 1]) {
    const name = 'x'.repeat(shift) + '\u{1F600}'.repeat(300_000);
    expect(readGpx(gpxFile(`<trk><name>${name}</name></trk>`)).tracks[0]?.name).toBe(name);
  }
});
