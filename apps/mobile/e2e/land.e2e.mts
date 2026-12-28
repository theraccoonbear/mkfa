/**
 * Whose land it is, on the first screen and while recording. Runs last, after
 * recorder.e2e.mts or prepare.mts has installed the app and allowed it the location.
 * The land services are replaced by what was recorded from them.
 */
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { LANDMARKS } from '../../../server/test/land/landmarks.ts';
import {
  adb,
  airplane,
  APP,
  back,
  coloured,
  instrument,
  longestDown,
  open,
  outlined,
  positionsInLog,
  read,
  reachTiles,
  screenshot,
  see,
  shell,
  standIn,
  tap,
  until,
} from './device.mts';
import { land } from './stand-in.mts';

const work = join(import.meta.dirname, '../../../build/emulator');
const TRACK = '/data/local/tmp/land.csv';
const PUBLIC = 'Public land, according to PAD-US and the county parcel data\\.';
const FILES = `/data/data/${APP}/files`;
/** Where the panel below the map begins. */
const PANEL = 600;

/** One fix a second. A recording ignores fixes from long before its start. */
async function feed(places: readonly { lat: number; lon: number }[]) {
  const now = Date.now();
  const rows = places.map(({ lat, lon }, i) => `${now + i * 1000},${lat},${lon},5,,,,`);
  await writeFile(join(work, 'land.csv'), rows.join('\n'));
  await adb('push', join(work, 'land.csv'), TRACK);
  await shell(`chmod 644 ${TRACK}`);
  await instrument('Feed', { track: TRACK, from: '0', to: String(rows.length) });
}
/** Stands at a place for some seconds. */
const stand = (place: { lat: number; lon: number }, seconds: number) =>
  feed(Array.from({ length: seconds }, () => place));

await airplane(true);
await shell(`pm revoke ${APP} android.permission.ACCESS_FINE_LOCATION`);
await shell(`pm revoke ${APP} android.permission.ACCESS_COARSE_LOCATION`);
await shell(`am force-stop ${APP}`);
// Replaces the emulator's own GPS.
await stand(LANDMARKS.devilsLake, 0);
const serve = await standIn(join(work, 'land-tiles'));
await open();

test('"Where am I" asks for the location, and says at once that there is no connection', async () => {
  await see('Tap the map or press .*');
  await tap('Where am I');
  // Android offers what was chosen last, which after recorder.e2e.mts is the approximate one.
  await tap('Precise');
  await tap('(?i)while using the app');
  await see('Waiting for the position.*');
  await stand(LANDMARKS.devilsLake, 3);
  const found = Date.now();
  await see('Position found, accurate to about 5 m\\.');
  await see('No connection, so there is no answer for this place\\.');
  const seconds = (Date.now() - found) / 1000;
  assert(seconds < 10, `it took ${seconds} s`);
  await screenshot('land-offline');
});

let stop = () => {};
// Also after a failure: this process would wait for the stand-in.
after(() => stop());
test('with a connection the owner and the outline of the parcel are shown', async () => {
  stop = await serve();
  await airplane(false);
  await reachTiles();
  await tap('Try again');
  await read(PUBLIC);
  await see('Owner: WIS DEPT NATL RESOURCES');
  await outlined('land-parcel', PANEL);
});

test('a tap on the map asks about that place', async () => {
  await shell(`am force-stop ${APP}`);
  await open();
  // It opens on the area that was looked at last; the middle of the map is within a kilometre.
  await see('Tap the map or press .*');
  await tap('Where am I');
  await stand(LANDMARKS.devilsLake, 3);
  await see(PUBLIC);
  await shell('input tap 372 330');
  await see('Place asked about: 43\\.41[78]\\d\\d, -89\\.74[45]\\d\\d');
  await see(PUBLIC);
});

test('while recording, the parcel follows the position once that is switched on', async () => {
  await tap('Record');
  await tap('Start');
  await stand(LANDMARKS.devilsLakeBluff, 3);
  await tap('Show whose land I am on');
  await read('While you record, your position is sent .*');
  await screenshot('land-explained');
  await tap('Show owners');
  await stand(LANDMARKS.devilsLakeBluff, 3);
  // By GeographicLib 26.5 m from the southern boundary, as in web-test/record.ts.
  await see('WIS DEPT NATL RESOURCES, boundary in 20 m');
  await outlined('land-recording', 700);
  await tap('Hide');
  await tap('Stop');
  await see('Start');
  await back();
  await see('Where am I');
});

test('when the map comes back while recording, the route lies over the outline', async () => {
  await airplane(true);
  stop();
  await shell(`am force-stop ${APP}`);
  // Without MapLibre's cache: with the style from there the map would not change it. It is put back,
  // because what the tests after this one show without a connection comes from it.
  await shell(`cd ${FILES} && mkdir aside && mv mbgl-offline.db* aside`);
  await open();
  await tap('Record');
  await tap('Start');
  // North over the southern boundary, which runs east and west: from 50 m outside to 66 m inside.
  const { lat, lon } = LANDMARKS.devilsLakeBluff;
  const walk = Array.from({ length: 40 }, (_, i) => {
    const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(lat, lon, 0, 3 * i - 77);
    assert(lat2 !== undefined && lon2 !== undefined);
    return { lat: lat2, lon: lon2 };
  });
  await feed(walk);
  await see('The map is not available\\.');
  stop = await serve();
  await airplane(false);
  await reachTiles();
  // Only now: what is asked for without a connection is not asked for again at the same place.
  await tap('Show whose land I am on');
  await tap('Show owners');
  await see('WIS DEPT NATL RESOURCES, boundary in 60 m');
  await outlined('land-outline', 640);
  const seen = { tiles: 0, line: 0, position: 0 };
  try {
    // The line is 134 pixels long at 0.87 m a pixel, and the symbols cover its ends. Under the
    // parcel its colour is another; when that happened, 39 pixels were left outside.
    await until('the route over the outline', async () => {
      seen.tiles = await coloured([0, 500, 720, 640], land);
      seen.line = await longestDown([0, 180, 720, 640], [0xd6, 0x33, 0x6c]);
      seen.position = await coloured([0, 180, 720, 640], [0x18, 0x64, 0xab]);
      return seen.tiles > 50_000 && seen.line > 70 && seen.position > 200;
    });
  } catch (error) {
    throw new Error(`seen: ${JSON.stringify(seen)}`, { cause: error });
  } finally {
    await screenshot('land-over-outline');
  }
  await tap('Hide');
  await tap('Stop');
  await see('Start');
  await back();
  // One more in the list would push another off the screen that a later test looks for.
  await tap('Recordings');
  await tap('.*, 0\\.12 kilometres, .*');
  await tap('Delete recording');
  await tap('Delete');
  await see('About mkfa');
  await back();
  await see('Where am I');
  await shell(`am force-stop ${APP}`);
  await shell(`cd ${FILES} && rm -f mbgl-offline.db* && mv aside/* . && rmdir aside`);
});

test('no position is in the log', async () => assert.deepEqual(await positionsInLog(), []));
