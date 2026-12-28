/**
 * Drives the release app on an emulator with a computed track as mock
 * locations. What the database has to hold follows from the track that was fed.
 */
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  adb,
  airplane,
  APP,
  appPid,
  back,
  booted,
  bounds,
  DATABASE,
  drawn,
  instrument,
  notifications,
  open,
  positionsInLog,
  read,
  query,
  reachTiles,
  screenshot,
  see,
  standIn,
  shell,
  storedFixes,
  tap,
  until,
  whiteness,
  type Row,
} from './device.mts';

const root = join(import.meta.dirname, '../../..');
const apks = join(root, 'build/apk-test');
const DEVICE_TRACK = '/data/local/tmp/track.csv';

/** A straight walk of 1.5 m/s in Devil's Lake State Park, one fix a second: computed, not recorded. */
const startTime = Date.now();
const track = Array.from({ length: 400 }, (_, i): Omit<Row, 'segment'> => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, i * 1.5);
  assert(lat2 !== undefined && lon2 !== undefined);
  // Every tenth fix has a position only.
  const known = i % 10 !== 9;
  return {
    time: startTime + i * 1000,
    lat: lat2,
    lon: lon2,
    accuracy: 3.5 + (i % 4),
    altitude: known ? 290 + i / 8 : null,
    altitude_accuracy: known ? 2.5 : null,
    speed: known ? 1.5 : null,
    speed_accuracy: known ? 0.25 : null,
  };
});

const feed = (from: number, to: number) =>
  instrument('Feed', { track: DEVICE_TRACK, from: String(from), to: String(to) });
const expected = (from: number, to: number, segment: number) =>
  track.slice(from, to).map((fix) => ({ segment, ...fix }));
const kilometres = (points: number) => ((points * 1.5) / 1000).toFixed(2);
/** With text of twice the size nothing on the recorder lies on something else (#56). */
async function checkLargeText() {
  const texts = [
    `${kilometres(9)} km`,
    '\\d:\\d\\d:\\d\\d',
    'My position',
    'The map is not available.',
    'Resume',
    'Stop',
  ];
  try {
    await shell('settings put system font_scale 2.0');
    // The emulator ignores a rotation, so it gets a wide screen instead.
    // 320 is the density of the emulator; 360 makes its screen 320 dp wide.
    for (const density of [320, 360]) {
      for (const turned of [0, 1]) {
        await shell(`am force-stop ${APP}`);
        await shell(`wm density ${density}`);
        await shell(`wm size ${turned ? '1280x720' : '720x1280'}`);
        await open();
        await see('The recording was interrupted at .*');
        const name = `large-text-${density}-${turned ? 'landscape' : 'portrait'}`;
        try {
          const size = turned ? 'cur=1280x720' : 'cur=720x1280';
          await until(`the screen to have ${size}`, async () =>
            (await shell('dumpsys window displays')).includes(size),
          );
          // The last to appear, which can move the others.
          await read('The map is not available.');
          // A map that was moved has one button more (#115). The notice lets the finger through.
          const { left, top, right, bottom } = await bounds('The map is not available.');
          const [x, y] = [(left + right) / 2, (top + bottom) / 2].map(Math.round);
          await shell(`input swipe ${x} ${y} ${(x ?? 0) - 150} ${y} 500`);
          await read('My position');
          const boxes = [];
          for (const text of texts) boxes.push({ text, ...(await bounds(text)) });
          for (const [i, a] of boxes.entries()) {
            for (const b of boxes.slice(i + 1)) {
              const apart =
                a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
              assert(apart, `${name}: ${JSON.stringify(a)} lies on ${JSON.stringify(b)}`);
            }
          }
        } finally {
          await screenshot(name);
        }
      }
    }
  } finally {
    await shell('wm size reset');
    await shell('wm density reset');
    await shell('settings put system font_scale 1.0');
    await shell(`am force-stop ${APP}`);
    await open();
  }
  await see('The recording was interrupted at .*');
}
const stateOf = (rows: readonly Row[]) => rows.map((row) => ({ ...row }));

await booted();
await adb('install', '-r', join(apks, 'app.apk'));
await adb('install', '-r', '-t', join(apks, 'recorder-test.apk'));
await shell(`appops set ${APP}.recorder.test android:mock_location allow`);
const trackFile = join(root, 'build/emulator/track.csv');
await writeFile(
  trackFile,
  track
    .map((fix) =>
      Object.values(fix)
        .map((value) => value ?? '')
        .join(','),
    )
    .join('\n'),
);
await adb('push', trackFile, DEVICE_TRACK);
await shell(`chmod 644 ${DEVICE_TRACK}`);
await adb('logcat', '-G', '16M');

test('the store on the SQLite of the device', async () => {
  await instrument('RecordingStoreTest');
  await instrument('DamageTest');
});

test('only the permissions that the app uses are requested', async () => {
  const dump = await shell(`dumpsys package ${APP}`);
  const requested = /requested permissions:\n((?: {6}\S.*\n)+)/.exec(dump)?.[1] ?? '';
  const names = requested
    .trim()
    .split(/\s*\n\s*/)
    .map((line) => line.replace(/:.*/, ''))
    .sort();
  assert.deepEqual(names, [
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_LOCATION',
    'android.permission.INTERNET',
    'android.permission.POST_NOTIFICATIONS',
    `${APP}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`,
  ]);
});

test('refusal, approximate location and location switched off are shown', async () => {
  await shell('cmd location set-location-enabled false');
  await open();
  await tap('Record');
  await tap('Start');
  await see('To draw and measure your route, .*');
  await tap('Continue');
  await tap('(?i)don.t allow');
  // Notifications are asked for in the same request.
  await tap('(?i)don.t allow');
  await see('Without access to your location .*');
  await tap('Ask again');
  await tap('Approximate.*');
  await tap('(?i)while using the app');
  await tap('(?i)allow');
  await see('Only your approximate location is allowed.*');
  await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`);
  await shell(`am force-stop ${APP}`);
  await open();
  await tap('Record');
  await tap('Start');
  await see('Location is switched off on this device.*');
  await tap('Not now');
  await shell('cmd location set-location-enabled true');
  assert.deepEqual(await query('SELECT * FROM recording'), []);
});

test('a recording survives lock, swiping away, a kill, lost signal and a pause', async () => {
  // Feeding nothing replaces the emulator's own GPS, whose position is not on the track.
  await feed(0, 0);
  await tap('Start');
  await see('Waiting for the first position.*');
  await feed(0, 20);
  await see(`${kilometres(19)} km`);
  assert.match(await notifications(), /Recording your route/);
  // The tree of views knows the numbers even when the map covers them.
  const white = await whiteness(200, 72, 520, 168);
  assert(white > 0.4, `the numbers are visible, on a panel that is ${white} white`);

  await shell('input keyevent SLEEP');
  await feed(20, 40);
  await shell('input keyevent WAKEUP');
  await shell('wm dismiss-keyguard');

  const pid = await appPid();
  const task = /taskId=(\d+)/.exec(await shell(`am stack list | grep ${APP}`))?.[1];
  assert(task, 'the app has a task');
  await shell(`am stack remove ${task}`);
  await feed(40, 60);
  assert.equal(await appPid(), pid, 'the process outlives its task');
  assert.deepEqual(stateOf(await storedFixes()), expected(0, 60, 0));

  // Killed while the track goes on; the system has to bring the service back.
  const feeding = feed(60, 140);
  await until('fixes before the kill', async () => (await storedFixes()).length >= 80);
  await shell(`kill -9 ${pid}`);
  const atKill = (await storedFixes()).length;
  await feeding;
  const rows = await storedFixes();
  const before = rows.filter((row) => row.segment === 0).length;
  const after = rows.length - before;
  assert.notEqual(await appPid(), pid);
  assert(before >= atKill, 'what was stored before the kill is still there');
  assert(after > 0, 'the system restarted the service');
  assert.deepEqual(stateOf(rows), [...expected(0, before, 0), ...expected(140 - after, 140, 1)]);
  console.log(`the kill cost ${140 - after - before} fixes`);

  // The track goes on 20 s later: longer than ADR-1005 connects.
  await feed(160, 180);
  await open();
  const walked = before - 1 + (after - 1) + 19;
  await see(`${kilometres(walked)} km`);
  // This container has no network, so the route is all there is.
  await drawn('the route without a tile server');
  await see('The map is not available.');

  await tap('Pause');
  await see('Resume');
  await feed(180, 185);
  await tap('Resume');
  await see('Pause');
  await feed(200, 210);
  await see(`${kilometres(walked + 9)} km`);
  await tap('Stop');
  await see('Start');
  assert.deepEqual(stateOf(await storedFixes()), [
    ...expected(0, before, 0),
    ...expected(140 - after, 140, 1),
    ...expected(160, 180, 1),
    ...expected(200, 210, 2),
  ]);
  const [recording] = await query<{ ended_at: number | null }>('SELECT ended_at FROM recording');
  assert.equal(typeof recording?.ended_at, 'number');
  assert.equal(
    await shell(`dumpsys activity services ${APP} | grep -c RecorderService || true`),
    '0',
  );
});

test('after a stop by the user or a reboot the app says that it was interrupted', async () => {
  await tap('Start');
  await see('Pause');
  await feed(220, 230);
  // What the Stop button of Android's task manager does.
  await shell(`cmd activity stop-app ${APP}`);
  await feed(230, 235);
  await open();
  await see('The recording was interrupted at .*');
  assert.deepEqual(stateOf(await storedFixes()), expected(220, 230, 0));
  await checkLargeText();

  await tap('Resume');
  await see('Pause');
  await feed(240, 250);
  await adb('reboot');
  await sleep(5000);
  await booted();
  assert.deepEqual(stateOf(await storedFixes()), [
    ...expected(220, 230, 0),
    ...expected(240, 250, 1),
  ]);
  await open();
  await see('The recording was interrupted at .*');
  await tap('Stop');
  await see(`${kilometres(18)} km`);
  const recordings = await query<{ ended_at: number }>(
    'SELECT ended_at FROM recording ORDER BY id',
  );
  assert.equal(recordings.length, 2);
  assert.equal(recordings[1]?.ended_at, track[249]?.time, 'it ends with its last fix');

  await shell(`am force-stop ${APP}`);
  await open();
  await tap('Recordings');
  await see(`.*, ${kilometres(18)} kilometres, .*`);
  await back();
});

test('a recording is drawn in airplane mode, and the map appears when there is a network', async () => {
  await airplane(true);
  await shell(`am force-stop ${APP}`);
  const serveTiles = await standIn(join(root, 'build/emulator/tiles'));
  await open();
  await feed(0, 0);
  await tap('Record');
  await tap('Start');
  await see('Pause');
  await feed(255, 295);
  await see(`${kilometres(39)} km`);
  const alone = await drawn('the route in airplane mode');
  await see('The map is not available.');

  const stopTiles = await serveTiles();
  try {
    await airplane(false);
    await reachTiles();
    const box = await drawn('the route on the map', true, 150);
    for (const side of ['left', 'top', 'right', 'bottom'] as const) {
      assert(Math.abs(box[side] - alone[side]) <= 3, 'the route stays where it was');
    }
    await see('Data from OpenStreetMap');
    // MapLibre itself loads the style, and keeps it, only at the start.
    await shell(`am force-stop ${APP}`);
    await open();
    await drawn('the route after a start with the map', true);
  } finally {
    stopTiles();
  }

  await airplane(true);
  await shell(`am force-stop ${APP}`);
  await open();
  await drawn('the route on the cached map', true);
  await see('Data from OpenStreetMap');
  await tap('Stop');
  await see('Start');
  await airplane(false);
});

test('location switched off and access taken away while recording are shown', async () => {
  await feed(0, 0);
  await tap('Start');
  await see('Pause');
  await feed(300, 305);
  await shell('cmd location set-location-enabled false');
  await see('Location is switched off: nothing is being recorded.');
  assert.match(await notifications(), /Location is off: nothing is being recorded/);
  await shell('cmd location set-location-enabled true');
  await feed(310, 315);
  assert.doesNotMatch(await notifications(), /Location is off/);
  assert.deepEqual(stateOf(await storedFixes()), [
    ...expected(300, 305, 0),
    ...expected(310, 315, 0),
  ]);

  // Android ends the process, and the restarted service may not use the location.
  await shell(`pm revoke ${APP} android.permission.ACCESS_FINE_LOCATION`);
  await until('the notification', async () =>
    /Recording was interrupted/.test(await notifications()),
  );
  await open();
  await see('The recording was interrupted at .*');
  await tap('Stop');
  await see('Start');
});

test('raw data are every stored fix and segment', async () => {
  await tap('Recordings');
  // The newest is the first in the list.
  await tap('.*, (.* kilometres, .*|distance not calculated yet)');
  await tap('Share raw data');
  await see('The file will contain:');
  await screenshot('share-raw');
  const file = JSON.parse(await shell(`cat /data/data/${APP}/cache/gpx-export/*/mkfa-*.json`));
  const [recording] = await query<{ id: number; startedAt: number; endedAt: number }>(
    'SELECT id, started_at AS startedAt, ended_at AS endedAt FROM recording ORDER BY id DESC LIMIT 1',
  );
  assert(recording);
  assert.deepEqual([file.startedAt, file.endedAt], [recording.startedAt, recording.endedAt]);
  const segments = await query<object>(
    `SELECT id, cause, started_at AS startedAt, ended_at AS endedAt FROM segment
      WHERE recording_id = ${recording.id} ORDER BY id`,
  );
  assert.deepEqual(
    file.segments,
    segments.map((segment) => ({ ...segment })),
  );
  const fixes = await query<object>(
    `SELECT fix.id, segment_id AS segment, time, lat, lon, accuracy, altitude,
      altitude_accuracy AS altitudeAccuracy, speed, speed_accuracy AS speedAccuracy
      FROM fix JOIN segment ON segment.id = segment_id
      WHERE recording_id = ${recording.id} ORDER BY fix.id`,
  );
  assert.equal(fixes.length, 10);
  // What the receiver did not give is left out.
  assert.deepEqual(
    file.fixes,
    fixes.map((fix) =>
      Object.fromEntries(Object.entries(fix).filter(([, value]) => value !== null)),
    ),
  );
  assert.match(file.system, /^android \d+$/);
  assert.match(file.app.commit, /^[0-9a-f]{40}(-dirty)?$/);
  await tap('Cancel');
  await back();
  await see('Open GPX file');
  await back();
  await see('Where am I');
});

test('a damaged database is kept, and the recording goes on in a new one', async () => {
  const kept = DATABASE.replace('.db', '-damaged-1.db');
  const sum = async (path: string) => (await shell(`sha256sum ${path}`)).split(' ')[0];
  // Taken away by an earlier test.
  await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`);
  await feed(0, 0);
  await tap('Record');
  await tap('Start');
  await see('Pause');
  await feed(320, 325);
  const pid = await appPid();
  await shell(`kill -STOP ${pid}`);
  // Without the log, which could still have a whole copy of the first page.
  await shell(`rm -f ${DATABASE}-wal ${DATABASE}-shm`);
  await shell(`dd if=/dev/zero of=${DATABASE} bs=100 count=1 conv=notrunc`);
  const damaged = await sum(DATABASE);
  const feeding = feed(330, 390);
  await shell(`kill -9 ${pid}`);
  await feeding;

  assert.equal(await sum(kept), damaged, 'the damaged file is kept as it is');
  const rows = await storedFixes();
  assert(rows.length > 0, 'the recording goes on');
  assert.deepEqual(stateOf(rows), expected(390 - rows.length, 390, 0));
  console.log(`the damage cost ${60 - rows.length} fixes`);
  await open();
  await see('Earlier recordings could not be opened.*');
  await see('Pause');
  await screenshot('damaged');
  await tap('Hide the notice');
  await tap('Stop');
  await see('Start');
  await tap('Recordings');
  await see('Earlier recordings could not be opened.*');
  await see('.*, (.* kilometres, .*|distance not calculated yet)');
  await screenshot('damaged-list');
  assert.equal((await query('SELECT id FROM recording')).length, 1);
  assert.equal((await query<{ user_version: number }>('PRAGMA user_version'))[0]?.user_version, 2);
  assert.equal(await sum(kept), damaged);
  await back();
  // For the tests of other files, which begin with a database of their own.
  await shell(`rm -f ${kept}*`);
});

test('no position of the track is in the log', async () =>
  assert.deepEqual(await positionsInLog(), []));
