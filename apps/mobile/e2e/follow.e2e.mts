/**
 * Follows the route of a GPX file while recording. Runs after land.e2e.mts, which has allowed the
 * app the location, and after gpx.e2e.mts, whose long recording is followed too.
 */
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  adb,
  airplane,
  APP,
  back,
  instrument,
  kill,
  open,
  painted,
  positionsInLog,
  read,
  screenshot,
  see,
  shell,
  tap,
  until,
} from './device.mts';

const work = join(import.meta.dirname, '../../../build/emulator');
const ROUTE = '/data/local/tmp/follow.gpx';
const TRACK = '/data/local/tmp/follow.csv';
const SPEED = 3;
const LENGTH = 300;
const START = Date.UTC(2026, 8, 1, 12);
/** Where the panel below the map begins. */
const PANEL = 600;

/** A straight line in Devil's Lake State Park: computed, not recorded. */
const at = (metres: number) => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, metres);
  assert(lat2 !== undefined && lon2 !== undefined);
  return { lat: lat2, lon: lon2 };
};

/** Runs along it, one fix a second. */
async function run(from: number, to: number) {
  const now = Date.now();
  const rows = Array.from({ length: to - from }, (_, i) => {
    const { lat, lon } = at((from + i) * SPEED);
    return `${now + i * 1000},${lat},${lon},4,,,,`;
  });
  await writeFile(join(work, 'follow.csv'), rows.join('\n'));
  await adb('push', join(work, 'follow.csv'), TRACK);
  await shell(`chmod 644 ${TRACK}`);
  await instrument('Feed', { track: TRACK, from: '0', to: String(rows.length) });
}
const left = (metres: number) => {
  const kilometres = (metres / 1000).toFixed(2).replace('.', '\\.');
  return `${kilometres} (km|kilometres) left`;
};

await airplane(true);
await shell(`am force-stop ${APP}`);
await run(0, 0);

test('the route of a file is followed, also after the app was killed', async () => {
  const points = [0, LENGTH].map((metres) => {
    const { lat, lon } = at(metres);
    const time = new Date(START + (metres / 1.5) * 1000).toISOString();
    return `<trkpt lat="${lat}" lon="${lon}"><time>${time}</time></trkpt>`;
  });
  const file = join(work, 'follow.gpx');
  await writeFile(
    file,
    `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test"><trk><trkseg>${points.join('')}</trkseg></trk></gpx>`,
  );
  await adb('push', file, ROUTE);
  await shell(`chmod 644 ${ROUTE}`);
  await instrument('Offer', {
    ...{ file: ROUTE, text: '2 points, from .*' },
    ...{ tap: 'Add to recordings', then: 'Follow this route' },
  });
  await tap('Follow this route');
  await read('Route of 0\\.30 (km|kilometres)');
  await screenshot('follow-chosen');
  await tap('Start');
  await run(0, 41);
  await read(left(LENGTH - 40 * SPEED));
  try {
    await until('both routes on the map', async () => {
      const [followed = 0, recorded = 0] = await painted(PANEL, [
        [0x18, 0x64, 0xab],
        [0xd6, 0x33, 0x6c],
      ]);
      return followed > 1000 && recorded > 1000;
    });
  } finally {
    await screenshot('follow');
  }
  await kill();
  await open();
  await read(left(LENGTH - 40 * SPEED));
  await tap('Stop');
  await see('Start');
  // It ended with the recording.
  await shell(`am force-stop ${APP}`);
  await open();
  await tap('Record');
  await see('Start');
  await assert.rejects(see('Stop following'));
  await back();
});

test('a route of 100,000 points is followed, and one tap ends it', async () => {
  await tap('Recordings');
  await tap('.*, 150\\.00 kilometres, .*');
  await see('Follow this route');
  await tap('Follow this route');
  const since = Date.now();
  try {
    await until('the long route', () => read('Route of 150\\.00 (km|kilometres)'), 120);
  } finally {
    await screenshot('follow-long-chosen');
  }
  console.log(`100,000 points: ready after ${Date.now() - since} ms`);
  await tap('Start');
  await run(0, 21);
  await read(left(149_998.5 - 20 * SPEED));
  await screenshot('follow-long');
  await tap('Stop following');
  await tap('Stop');
  await see('Start');
  await back();
  await see('Where am I');
});

test('no position is in the log', async () => assert.deepEqual(await positionsInLog(), []));
