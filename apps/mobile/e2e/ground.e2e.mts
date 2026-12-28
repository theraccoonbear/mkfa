/**
 * Climb from the height of the ground, without a connection and with one. Runs after
 * recorder.e2e.mts or prepare.mts has installed the app. The terrain tiles are recorded ones.
 */
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  adb,
  airplane,
  APP,
  instrument,
  kill,
  open,
  positionsInLog,
  reachTiles,
  screenshot,
  see,
  shell,
  standIn,
  tap,
} from './device.mts';

const work = join(import.meta.dirname, '../../../build/emulator');
const POINTS = 901;
const STEP = 1.5;
const START = Date.UTC(2026, 7, 1, 12);
/** By USGS 3DEP, 78 m up and 153 m down: 3dep.json, straight walk, its first 1,350 m. */
const CLIMB = 'Climb 7[4-9] metres|Climb 8[0-2] metres';
const DESCENT = 'Descent 1(4[89]|5\\d) metres';
const BY_GROUND = 'Height of the ground under the route.*';
const BY_GPS = 'An estimate by GPS.*';

/** A straight walk of 1.5 m/s in Devil's Lake State Park whose altitude swings by 60 m: computed. */
const points = Array.from({ length: POINTS }, (_, i) => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, i * STEP);
  const elevation = 350 + 30 * Math.sin(i / 40);
  const time = new Date(START + i * 1000).toISOString();
  return `<trkpt lat="${lat2}" lon="${lon2}"><ele>${elevation}</ele><time>${time}</time></trkpt>`;
});

await airplane(true);
await shell(`am force-stop ${APP}`);
const serve = await standIn(join(work, 'ground-tiles'));
let stop = () => {};
// Also after a failure: this process would wait for the stand-in.
after(() => stop());

test('without a connection the climb is one by GPS, and says so', async () => {
  const file = join(work, 'ground.gpx');
  await writeFile(
    file,
    `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test"><trk><trkseg>${points.join('\n')}</trkseg></trk></gpx>`,
  );
  const onDevice = '/data/local/tmp/ground.gpx';
  await adb('push', file, onDevice);
  await shell(`chmod 644 ${onDevice}`);
  await instrument('Offer', {
    file: onDevice,
    text: `${POINTS} points, from .*`,
    tap: 'Add to recordings',
    then: 'Delete recording',
  });
  await see(BY_GPS);
  // 30 m from the start and then three times 60 m, a little less when smoothed.
  await see('Climb (19|20|21)\\d metres');
  await screenshot('ground-by-gps');
});

test('with a connection it becomes that of the ground by itself', async () => {
  stop = await serve();
  await airplane(false);
  await reachTiles();
  // The next attempt follows after a minute at most.
  await see(BY_GROUND)
    .catch(() => see(BY_GROUND))
    .catch(() => see(BY_GROUND));
  await see(CLIMB);
  await see(DESCENT);
  await screenshot('ground');
});

test('the tiles are kept for a time without a connection', async () => {
  stop();
  await airplane(true);
  await kill();
  await open();
  await tap('Recordings');
  await tap('.*, 1\\.35 kilometres, 15 minutes');
  await see(BY_GROUND);
  await see(CLIMB);
});

test('no position is in the log', async () => assert.deepEqual(await positionsInLog(), []));
