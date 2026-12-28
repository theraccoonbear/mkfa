/**
 * GPX files from another app and to another app. Runs after recorder.e2e.mts or
 * prepare.mts has installed the app and after history.e2e.mts, among whose recordings it adds some.
 */
import { loadGeoid, readGpx } from '@mkfa/core';
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  adb,
  APP,
  coloured,
  drawn,
  instrument,
  kill,
  open,
  positionsInLog,
  query,
  screenshot,
  see,
  shell,
  storedFixes,
  tap,
  until,
} from './device.mts';

const work = join(import.meta.dirname, '../../../build/emulator');
const EXPORTS = `/data/data/${APP}/cache/gpx-export`;
const START = Date.UTC(2026, 6, 1, 12);
const STEP = 1.5;
const RASPBERRY = [0xa6, 0x1e, 0x4d];
const NEAR_BLACK = [0x21, 0x25, 0x29];
const geoid = await loadGeoid();

/** A straight walk of 1.5 m/s in Devil's Lake State Park, one point a second: computed, not recorded. */
const walk = Array.from({ length: 100_000 }, (_, i) => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, i * STEP);
  assert(lat2 !== undefined && lon2 !== undefined);
  return { time: START + i * 1000, lat: lat2, lon: lon2, elevation: 290 + (i % 60) / 4 };
});

/** Leaves a file with so many points of a walk on the device. */
async function offerable(points: number, from = walk): Promise<string> {
  const lines = from
    .slice(0, points)
    .map(
      ({ time, lat, lon, elevation }) =>
        `<trkpt lat="${lat}" lon="${lon}"><ele>${elevation}</ele><time>${new Date(time).toISOString()}</time></trkpt>`,
    );
  const file = join(work, `${points}.gpx`);
  await writeFile(
    file,
    `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test"><trk><name>Secret place</name><trkseg>\n${lines.join('\n')}\n</trkseg></trk></gpx>`,
  );
  const onDevice = `/data/local/tmp/${points}.gpx`;
  await adb('push', file, onDevice);
  await shell(`chmod 644 ${onDevice}`);
  return onDevice;
}

const kilometres = (points: number) => `${(((points - 1) * STEP) / 1000).toFixed(2)}`;
const counts = async () => {
  const [row] = await query<{ recordings: number; segments: number; fixes: number }>(
    `SELECT (SELECT count(*) FROM recording) AS recordings, (SELECT count(*) FROM segment) AS segments,
      (SELECT count(*) FROM fix) AS fixes`,
  );
  assert(row);
  return { ...row };
};

/** Opens the file with the app, adds it, and prints how long both took. */
async function add(points: number, args: Record<string, string> = {}, from = walk) {
  const output = await instrument('Offer', {
    file: await offerable(points, from),
    text: `${points} points, from .*`,
    tap: 'Add to recordings',
    then: 'Delete recording',
    ...args,
  });
  const took = (key: string) =>
    new RegExp(`INSTRUMENTATION_RESULT: ${key}=(\\d+)`).exec(output)?.[1];
  console.log(
    `${points} points: shown after ${took('shown')} ms, stored and shown again after ${took('then')} ms`,
  );
}

test('a file opened from another app becomes a recording', async () => {
  const before = await counts();
  await add(14_400);
  await see(`Distance ${kilometres(14_400)} kilometres|${kilometres(14_400)} km`);
  await drawn('imported', 'any');
  assert.deepEqual(await counts(), {
    recordings: before.recordings + 1,
    segments: before.segments + 1,
    fixes: before.fixes + 14_400,
  });
  const rows = await storedFixes();
  walk.slice(0, 14_400).forEach(({ time, lat, lon, elevation }, i) => {
    const row = rows[i];
    assert(row, `fix ${i}`);
    assert.deepEqual([row.time, row.lat, row.lon], [time, lat, lon]);
    assert(Math.abs((row.altitude ?? NaN) - elevation - geoid.height({ lat, lon })) < 1e-9);
    assert.deepEqual([row.accuracy, row.speed], [null, null]);
  });
});

test('it is shared with other apps as the same file, which is private and goes away', async () => {
  await tap('Share as GPX');
  await see('The file will contain:');
  await see('.* 14400 points as received, not corrected');
  await screenshot('share');
  await tap('Share file');
  try {
    await see('Receiver');
  } finally {
    await screenshot('share-sheet');
  }
  const [file = '', ...others] = (await shell(`find ${EXPORTS} -type f`)).split('\n');
  assert.deepEqual(others, []);
  assert.match(file, /\/[0-9a-f-]{36}\/mkfa-\d{4}-\d\d-\d\d-\d{4}\.gpx$/);
  // Another app has another user id, and the directory of this one is closed to it.
  assert.match(await shell(`stat -c %A /data/data/${APP}`), /^drwx.*--x$|^drwx.*---$/);
  assert.match(await shell(`su 2000 ls ${EXPORTS} 2>&1 || true`), /Permission denied/);

  // Until here nobody has it but the app; the choice lets one other app read it.
  await instrument('Screen', { text: 'Receiver', tap: '1', stay: '5000' });
  const received = `/data/data/${APP}.recorder.test/files`;
  const address = await shell(`cat ${received}/address`);
  assert.match(address, /^content:\/\//);
  assert(
    address.endsWith(file.slice(file.lastIndexOf('/gpx-export/'))),
    'the address ends with the path',
  );
  const copy = join(work, 'shared.gpx');
  await adb('pull', `${received}/received.gpx`, copy);
  const points = readGpx(await readFile(copy, 'utf8')).tracks.flatMap(({ segments }) =>
    segments.flat(),
  );
  assert.equal(points.length, 14_400);
  points.forEach((point, i) => {
    const from = walk[i];
    assert(from);
    assert.deepEqual([point.time, point.lat, point.lon], [from.time, from.lat, from.lon]);
    // Written with two decimals.
    assert(Math.abs((point.elevation ?? NaN) - from.elevation) <= 0.005 + 1e-9);
  });
  await see('Share as GPX');
  await kill();
  await open();
  await until('the file to be removed', async () =>
    (await shell(`ls ${EXPORTS} 2>&1 || true`)).includes('No such'),
  );
});

test('wrong positions are left out, and a switch shows them', async () => {
  // 12 points 300 m to the side: nobody gets there in a second, and back.
  const flawed = walk.map((point, i) => {
    if (i < 300 || i >= 312) return point;
    const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(point.lat, point.lon, 150, 300);
    assert(lat2 !== undefined && lon2 !== undefined);
    return { ...point, lat: lat2, lon: lon2 };
  });
  await add(900, {}, flawed);
  await see(`Distance ${kilometres(900)} kilometres|${kilometres(900)} km`);
  await see('12 of 900 points corrected');
  const { left, top, right, bottom } = await drawn('judged', 'any');
  // The walk goes up to the right. The triangle is raspberry, the square near-black.
  await until('the symbols of the start and the end', async () => {
    const start = await coloured([left - 40, bottom - 40, left + 20, bottom + 30], RASPBERRY);
    const end = await coloured([right - 20, top - 30, right + 50, top + 20], NEAR_BLACK);
    return start > 200 && end > 400;
  });
  // The 12 points lie below the walk.
  const aside = [200, 300, 500, 575] as const;
  assert.equal(await coloured(aside, NEAR_BLACK), 0);
  await tap('Show the points as received');
  await see('.* km: × 0 left out, ◆ 12 moved');
  await see(`Distance ${kilometres(900)} kilometres|${kilometres(900)} km`);
  await until('the edges of the diamonds', async () => (await coloured(aside, NEAR_BLACK)) > 30);
  await drawn('received', 'any');
  const rows = await storedFixes();
  assert.deepEqual(
    rows.map(({ time, lat, lon }) => [time, lat, lon]),
    flawed.slice(0, 900).map(({ time, lat, lon }) => [time, lat, lon]),
    'the stored fixes are those of the file',
  );
});

test('a file that another app shares is opened too, and a large one', async () => {
  await add(100_000, { share: '1' });
  await see(`Distance ${kilometres(100_000)} kilometres|${kilometres(100_000)} km`);
  await screenshot('imported-large');
});

test('a kill while a file is added leaves all of it or nothing', async () => {
  const before = await counts();
  await instrument('Offer', { file: await offerable(100_000), text: 'Add to recordings' });
  await tap('Add to recordings');
  await kill();
  await open();
  const { recordings, segments, fixes } = await counts();
  const added = recordings - before.recordings;
  console.log(`killed ${added === 0 ? 'before' : 'after'} the commit`);
  assert(added === 0 || added === 1);
  assert.deepEqual([segments, fixes], [before.segments + added, before.fixes + added * 100_000]);
});

test('a file that is no GPX is refused in plain words', async () => {
  const file = '/data/local/tmp/other.gpx';
  await shell(`echo 'hello 43.41800' > ${file}; chmod 644 ${file}`);
  await instrument('Offer', { file, text: 'This is not a GPX file that the app can read.' });
  await screenshot('refused');
  await tap('Close');
});

test('no position is in the log', async () => assert.deepEqual(await positionsInLog(), []));
