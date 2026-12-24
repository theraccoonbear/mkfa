/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  GpxError,
  MAX_GPX_ITEMS,
  MAX_GPX_LENGTH,
  readGpx,
  writeGpx,
  type Gpx,
  type GpxPoint,
  type Point,
} from '../src/index.ts';
import { schemaErrors } from './xmllint.ts';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const gpxFile = (content: string) =>
  `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test">${content}</gpx>`;
const pointFile = (content: string, lat = '43.4', lon = '-89.7') =>
  gpxFile(`<trk><trkseg><trkpt lat="${lat}" lon="${lon}">${content}</trkpt></trkseg></trk>`);
const onePoint = (point: GpxPoint): Gpx => ({ tracks: [{ segments: [[point]] }] });
const firstPoint = (gpx: Gpx) => gpx.tracks[0]?.segments[0]?.[0];

test('the schema fixture is the pinned one', () => {
  expect(createHash('sha256').update(fixture('gpx-1.1.xsd')).digest('hex')).toBe(
    '9e4d1988b862edbe556305b130f8f6f1b29864fefd0dc02d5dab04ccdd1f34d6',
  );
});

describe('reads files with the structure of common exporters', () => {
  const start = Date.UTC(2026, 0, 2, 15, 4, 5);

  test.each<[string, Gpx]>([
    [
      'garmin-connect.gpx',
      {
        tracks: [
          {
            name: 'Synthetic Running',
            segments: [
              [
                {
                  lat: 43.41800000332296,
                  lon: -89.73000000230968,
                  elevation: 294.20001220703125,
                  time: start,
                },
                { lat: 43.4181, lon: -89.7301, elevation: 294.6000061035156, time: start + 3250 },
              ],
            ],
          },
        ],
      },
    ],
    [
      'strava.gpx',
      {
        tracks: [
          {
            name: 'Gr\u{F6}\u{DF}e & H\u{F6}he \u{1F97E}',
            segments: [
              [
                { lat: 43.418, lon: -89.73, elevation: 294.2, time: start },
                { lat: 43.4181, lon: -89.7301, elevation: 294.6, time: start + 1000 },
              ],
            ],
          },
        ],
      },
    ],
    [
      'osmand.gpx',
      {
        name: '2026-01-02_15-04_Fri',
        tracks: [
          {
            segments: [
              [{ lat: 43.418, lon: -89.73, elevation: 294.2, time: start }],
              [
                { lat: 43.4181, lon: -89.7301 },
                { lat: 43.4182, lon: -89.7302, elevation: -1.5 },
              ],
            ],
          },
        ],
      },
    ],
    [
      'opentracks.gpx',
      {
        tracks: [
          {
            name: '2026-01-02T16:04+01',
            segments: [
              [{ lat: 43.418, lon: -89.73, elevation: 294.2, time: start + 123 }],
              [{ lat: 43.4181, lon: -89.7301, time: start + 60123 }],
            ],
          },
        ],
      },
    ],
  ])('%s', async (name, expected) => {
    const text = fixture(name);
    expect(await schemaErrors(text)).toEqual([]);
    expect(readGpx(text)).toStrictEqual(expected);
  });
});

test('a prefixed GPX namespace is read, and look-alikes elsewhere are not', () => {
  const text = `<g:gpx xmlns:g="http://www.topografix.com/GPX/1/1" version="1.1" creator="test">
    <g:wpt lat="1" lon="1"><g:name>waypoint</g:name></g:wpt>
    <g:rte><g:name>route</g:name><g:rtept lat="2" lon="2"/></g:rte>
    <g:trk><g:name>track</g:name><g:extensions><name>x</name><trkseg/></g:extensions>
    <g:trkseg><g:trkpt lat="3" lon="4"><g:name>point</g:name></g:trkpt></g:trkseg></g:trk></g:gpx>`;
  expect(readGpx(text)).toStrictEqual({
    tracks: [{ name: 'track', segments: [[{ lat: 3, lon: 4 }]] }],
  });
});

describe('accepts and refuses the same values as the schema', () => {
  test.each([
    '2026-01-02T03:04:05Z',
    '2026-01-02T03:04:05.1Z',
    '2026-01-02T03:04:05.123456789Z',
    '2026-01-02T03:04:05+05:30',
    '2026-01-02T03:04:05-14:00',
    '2026-01-02T03:04:05',
    '2024-02-29T00:00:00Z',
    '2000-02-29T00:00:00Z',
    '0001-01-01T00:00:00Z',
    '2026-01-02T24:00:00Z',
    '',
    'yesterday',
    '2026-01-02',
    '2026-01-02 03:04:05Z',
    '2026-01-02T03:04Z',
    '2026-01-02T03:04:05.Z',
    '2026-01-02T03:04:05z',
    '2026-1-2T03:04:05Z',
    '2026-00-02T03:04:05Z',
    '2026-13-02T03:04:05Z',
    '2026-01-00T03:04:05Z',
    '2026-02-29T00:00:00Z',
    '1900-02-29T00:00:00Z',
    '2026-04-31T00:00:00Z',
    '2026-01-02T24:00:01Z',
    '2026-01-02T25:00:00Z',
    '2026-01-02T03:60:00Z',
    '2026-01-02T03:04:60Z',
    '2026-01-02T03:04:05+15:00',
    '2026-01-02T03:04:05+0530',
    '1767323045',
  ])('time %j', async (time) => {
    const text = pointFile(`<time>${time}</time>`);
    if ((await schemaErrors(text)).length > 0) {
      expect(() => readGpx(text)).toThrow(`line 1: invalid time ${JSON.stringify(time)}`);
    } else {
      const iso = time.trim();
      const expected = Date.parse(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
      expect(firstPoint(readGpx(text))?.time).toBe(expected);
    }
  });

  test.each(['0', '-0.5', '+1.25', '.5', '5.', ' 7 ', '', 'x', '1,5', '0x10', 'NaN', 'INF', '1 2'])(
    'elevation %j',
    async (elevation) => {
      const text = pointFile(`<ele>${elevation}</ele>`);
      if ((await schemaErrors(text)).length > 0) {
        expect(() => readGpx(text)).toThrow('line 1: invalid elevation');
      } else {
        expect(firstPoint(readGpx(text))?.elevation).toBe(Number(elevation));
      }
    },
  );

  test.each([
    ['90', '179.9999'],
    ['-90', '-180'],
    ['90.0001', '0'],
    ['-90.0001', '0'],
    ['0', '180.0001'],
    ['0', '-180.0001'],
    ['', '0'],
    ['0', 'NaN'],
    ['43,4', '0'],
  ])('position %j, %j', async (lat, lon) => {
    const text = pointFile('', lat, lon);
    if ((await schemaErrors(text)).length > 0) {
      expect(() => readGpx(text)).toThrow(/line 1: invalid (lat|lon) /);
    } else {
      expect(firstPoint(readGpx(text))).toStrictEqual({ lat: Number(lat), lon: Number(lon) });
    }
  });
});

test('space around a value is ignored', () => {
  const text = pointFile('<ele>\n1.5 </ele><time>\n2026-01-02T03:04:05Z </time>', ' 1 ', '\n2\n');
  expect(firstPoint(readGpx(text))).toStrictEqual({
    lat: 1,
    lon: 2,
    elevation: 1.5,
    time: Date.UTC(2026, 0, 2, 3, 4, 5),
  });
});

test('reads two forms the schema excludes: an exponent and longitude 180', () => {
  const text = pointFile('<ele>-1.5E-5</ele>', '1e-5', '180');
  expect(firstPoint(readGpx(text))).toStrictEqual({ lat: 0.00001, lon: 180, elevation: -0.000015 });
});

test.each([
  ['', 'line 1: no root element'],
  ['not xml', 'line 1: text outside the root element'],
  ['<html></html>', 'line 1: not a GPX file'],
  [gpxFile('\n<trk>\n<trkseg></trk>'), 'line 3: end tag "trk" where "trkseg" is expected'],
  ['<gpx version="1.1"/>', 'line 1: not GPX 1.1: its namespace is ""'],
  [
    '<gpx xmlns="http://www.topografix.com/GPX/1/0" version="1.0"/>',
    'line 1: not GPX 1.1: its namespace is "http://www.topografix.com/GPX/1/0"',
  ],
  [gpxFile('<trk><trkseg><trkpt lon="1"/></trkseg></trk>'), 'line 1: a track point has no lat'],
  [pointFile('<ele>1</ele><ele>2</ele>'), 'line 1: repeated elevation'],
  [pointFile('<ele>1<b/>2</ele>'), 'line 1: unexpected element in ele'],
  [pointFile('<ele>1e999</ele>'), 'line 1: invalid elevation "1e999"'],
  [pointFile(`<ele>${'9'.repeat(401)}</ele>`), `line 1: invalid elevation "${'9'.repeat(60)}..."`],
])('refuses with a clear error (case %#)', (text, message) => {
  expect(() => readGpx(text)).toThrow(new GpxError(message));
});

describe('hostile files', () => {
  test.each([
    ['external entity', '<!DOCTYPE gpx [<!ENTITY x SYSTEM "file:///etc/passwd">]>', '&x;'],
    ['external DTD', '<!DOCTYPE gpx SYSTEM "http://example.invalid/x.dtd">', ''],
    [
      'entity bomb',
      '<!DOCTYPE gpx [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>',
      '&b;',
    ],
  ])('%s', (_name, doctype, content) => {
    const text = doctype + gpxFile(`<trk><name>${content}</name></trk>`);
    expect(() => readGpx(text)).toThrow(new GpxError('line 1: a DOCTYPE is not accepted'));
  });

  test('a file over the length limit', () => {
    expect(() => readGpx(' '.repeat(MAX_GPX_LENGTH + 1))).toThrow('the file is longer than');
  });

  test('more points than the limit', () => {
    const file = (points: number) =>
      gpxFile(`<trk><trkseg>${'<trkpt lat="1" lon="2"/>'.repeat(points)}</trkseg></trk>`);
    const most = MAX_GPX_ITEMS - 2; // the track and the segment count too
    expect(readGpx(file(most)).tracks[0]?.segments[0]).toHaveLength(most);
    expect(() => readGpx(file(most + 1))).toThrow(`more than ${MAX_GPX_ITEMS} tracks`);
  });
});

describe('written files are valid and read back the same', () => {
  /** Deterministic numbers in [0, 1) (mulberry32). */
  function random(seed: number): () => number {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const next = random(3);
  const synthetic: GpxPoint[] = Array.from({ length: 500 }, (_, i) => ({
    lat: next() * 180 - 90,
    lon: next() * 360 - 180,
    ...(i % 3 === 0 ? {} : { elevation: next() * 9000 - 400 }),
    ...(i % 5 === 0 ? {} : { time: Math.floor(next() * 4e12) }),
  }));

  test.each<[string, Gpx]>([
    ['no tracks', { tracks: [] }],
    ['empty track and segments', { tracks: [{ segments: [] }, { segments: [[], []] }] }],
    [
      'several tracks and segments',
      {
        name: 'file',
        tracks: [
          { name: 'a', segments: [synthetic.slice(0, 200), synthetic.slice(200, 201)] },
          { segments: [synthetic.slice(201)] },
        ],
      },
    ],
    [
      'markup in a name',
      { name: '<a b="c">&amp;]]>', tracks: [{ name: '\'"<!--', segments: [] }] },
    ],
    ['spacing in a name', { name: ' a\r\nb\rc\td\n', tracks: [{ name: '', segments: [] }] }],
    ['other scripts in a name', { name: '\u{540D}\u{524D} \u{1F97E}', tracks: [] }],
    ['very small numbers', onePoint({ lat: 1.5e-7, lon: -5e-324, elevation: 1e-10 })],
    ['very large numbers', onePoint({ lat: 90, lon: -180, elevation: -1.2345e21 })],
    ['earliest time', onePoint({ lat: 0, lon: 0, time: -62135596800000 })],
    ['latest time', onePoint({ lat: 0, lon: 0, time: 253402300799999 })],
  ])('%s', async (_name, gpx) => {
    const text = writeGpx(gpx);
    expect(await schemaErrors(text)).toEqual([]);
    expect(readGpx(text)).toStrictEqual(gpx);
  });

  test('longitude 180 is written as -180', async () => {
    const text = writeGpx(onePoint({ lat: 10, lon: 180 }));
    expect(await schemaErrors(text)).toEqual([]);
    expect(firstPoint(readGpx(text))).toStrictEqual({ lat: 10, lon: -180 });
  });

  test('characters XML cannot hold are replaced', async () => {
    const text = writeGpx({ name: `a\u{0}b${String.fromCharCode(0xd800)}c`, tracks: [] });
    expect(await schemaErrors(text)).toEqual([]);
    expect(readGpx(text).name).toBe('a\u{FFFD}b\u{FFFD}c');
  });
});

test('an altitude above the ellipsoid is not written as an elevation', () => {
  const recorded: Point = { lat: 43.4, lon: -89.7, time: 0, altitude: 258.6 };
  // @ts-expect-error it has to be converted first
  expect(writeGpx(onePoint(recorded))).not.toContain('<ele>');
});

test.each<[GpxPoint, string]>([
  [{ lat: 91, lon: 0 }, 'invalid position 91, 0'],
  [{ lat: 0, lon: NaN }, 'invalid position 0, NaN'],
  [{ lat: 0, lon: 0, elevation: Infinity }, 'invalid elevation Infinity'],
  [{ lat: 0, lon: 0, time: NaN }, 'invalid time NaN'],
  [{ lat: 0, lon: 0, time: 253402300800000 }, 'invalid time 253402300800000'],
])('refuses to write %j', (point, message) => {
  expect(() => writeGpx(onePoint(point))).toThrow(new GpxError(message));
});
