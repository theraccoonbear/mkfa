/**
 * Drives the release app on an emulator with a computed track as mock
 * locations. What the database has to hold follows from the track that was fed.
 */
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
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
  EVENTS,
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
  storedEvents,
  storedFixes,
  tap,
  until,
  whiteness,
  type Row,
  type StoredEvent,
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
/** The notice about a kept file with text of twice the size, on both screens. */
async function checkLargeNotice() {
  const notice = 'Earlier recordings could not be opened.*';
  const isWithin = ({ left, right }: { left: number; right: number }) =>
    left >= 0 && right <= 720 && right - left > 300;
  try {
    await shell('settings put system font_scale 2.0');
    await shell('wm density 360');
    await shell(`am force-stop ${APP}`);
    await open();
    await tap('Record');
    const start = await bounds('Start');
    const hide = await bounds('Hide the notice');
    assert(start.right <= hide.left || start.bottom <= hide.top, 'the buttons are apart');
    await screenshot('damaged-large-text');
    // The buttons come first when there is not enough room.
    await shell('input swipe 360 1150 360 350 500');
    await shell('input swipe 360 1150 360 350 500');
    assert(isWithin(await bounds(notice)));
    await screenshot('damaged-large-text-notice');
    await tap('Recordings');
    assert(isWithin(await bounds(notice)));
    await screenshot('damaged-large-text-list');
  } finally {
    await shell('wm density reset');
    await shell('settings put system font_scale 1.0');
    await shell(`am force-stop ${APP}`);
    await open();
  }
}
const stateOf = (rows: readonly Row[]) => rows.map((row) => ({ ...row }));

const eventsOf = (events: readonly StoredEvent[], kind: string) =>
  events.filter((event) => event.kind === kind);
/** Waits for an event of the newest recording and returns all that there are then. */
const noted = (what: string, wanted: (event: StoredEvent) => boolean) =>
  until(
    what,
    async () => {
      const events = await storedEvents();
      return events.some(wanted) && events;
    },
    120,
  );
const powerOf = ({ value }: StoredEvent) => value['power'] as Record<string, unknown> | undefined;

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

const wake = async () => {
  await shell('input keyevent WAKEUP');
  await shell('wm dismiss-keyguard');
};
/**
 * Every test that records begins here, so that it does not matter where the one before ended. The
 * app would open on the recorder instead if a recording were unfinished: that is a failure.
 */
async function begin() {
  await wake();
  await airplane(false);
  await shell('cmd location set-location-enabled true');
  for (const name of ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'POST_NOTIFICATIONS']) {
    await shell(`pm grant ${APP} android.permission.${name}`);
  }
  await shell(`am force-stop ${APP}`);
  // A question of the system about permissions stays on top of the app otherwise.
  await shell(`am start -W --activity-clear-task -n ${APP}/.MainActivity`);
  await see('Where am I');
  // Feeding nothing replaces the emulator's own GPS, whose position is not on the track.
  await feed(0, 0);
}

/** Only a failed test may leave a recording running: `begin` finds one of a test that passed. */
afterEach(async (context) => {
  if (!('passed' in context) || context.passed) return;
  // The app has not been opened yet.
  if (!(await shell(`ls ${DATABASE} 2>/dev/null || true`))) return;
  await wake();
  const running = await query('SELECT id FROM recording WHERE ended_at IS NULL');
  if (running.length === 0) return;
  await shell(`am force-stop ${APP}`);
  await open();
  await tap('Stop');
  await see('Start');
});

test('the store on the SQLite of the device', async () => {
  await instrument('RecordingStoreTest');
  await instrument('DamageTest');
  await instrument('EventStoreTest');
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
  await see('(?i)don.t allow');
  throw new Error('deliberate failure, to be taken out again (#187)');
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
  assert.match(
    await shell(`dumpsys package ${APP}`),
    /POST_NOTIFICATIONS: granted=true/,
    'the answer about notifications counts',
  );
});

test('a recording survives lock, swiping away, a kill, lost signal and a pause', async () => {
  await begin();
  await tap('Record');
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
  await wake();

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
  const [recording] = await query<{ ended_at: number | null }>(
    'SELECT ended_at FROM recording ORDER BY id DESC LIMIT 1',
  );
  assert.equal(typeof recording?.ended_at, 'number');

  const events = await storedEvents();
  // Every segment begins with the state of the power, and after a kill with the reason for it.
  assert.deepEqual(
    [0, 1, 2].map((n) => events.filter(({ segment }) => segment === n).at(0)?.kind),
    ['power', 'processEnded', 'power'],
  );
  assert.deepEqual(
    eventsOf(events, 'power')
      .filter(({ segment }) => segment === 0)
      .slice(0, 3)
      .map(({ value }) => value['screenOn']),
    [true, false, true],
    'the screen was switched off and on',
  );
  const [ended, ...others] = eventsOf(events, 'processEnded');
  assert.deepEqual(others, []);
  // SIGKILL is 9, and Android calls a death by a signal REASON_SIGNALED.
  assert.deepEqual([ended?.value['reason'], ended?.value['status']], ['signaled', 9]);
  assert.deepEqual(
    eventsOf(events, 'pause').map(({ segment, value }) => ({ segment, value })),
    [{ segment: 1, value: { source: 'button' } }],
  );
  assert.equal(
    await shell(`dumpsys activity services ${APP} | grep -c RecorderService || true`),
    '0',
  );
});

test('after a stop by the user or a reboot the app says that it was interrupted', async () => {
  await begin();
  const before = await query('SELECT id FROM recording');
  await tap('Record');
  await tap('Start');
  await see('Pause');
  await feed(220, 230);
  throw new Error('deliberate failure, to be taken out again (#187)');
  // What the Stop button of Android's task manager does.
  await shell(`cmd activity stop-app ${APP}`);
  await feed(230, 235);
  await open();
  await see('The recording was interrupted at .*');
  assert.deepEqual(stateOf(await storedFixes()), expected(220, 230, 0));
  await checkLargeText();

  await tap('Resume');
  await see('Pause');
  const [ended] = eventsOf(
    await noted('the reason', ({ kind }) => kind === 'processEnded'),
    'processEnded',
  );
  assert.deepEqual([ended?.segment, ended?.value['reason']], [1, 'userRequested']);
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
  assert.equal(recordings.length, before.length + 1);
  assert.equal(recordings.at(-1)?.ended_at, track[249]?.time, 'it ends with its last fix');

  await shell(`am force-stop ${APP}`);
  await open();
  await tap('Recordings');
  await see(`.*, ${kilometres(18)} kilometres, .*`);
  await back();
});

test('a recording is drawn in airplane mode, and the map appears when there is a network', async () => {
  await begin();
  await airplane(true);
  await shell(`am force-stop ${APP}`);
  const serveTiles = await standIn(join(root, 'build/emulator/tiles'));
  await open();
  await tap('Record');
  await tap('Start');
  await see('Pause');
  await feed(255, 335);
  await see(`${kilometres(79)} km`);
  const alone = await drawn('the route in airplane mode');
  await see('The map is not available.');

  const stopTiles = await serveTiles();
  try {
    await airplane(false);
    await reachTiles();
    const box = await drawn('the route on the map', true, 150);
    for (const side of ['left', 'top', 'right', 'bottom'] as const) {
      const moved = `${JSON.stringify(alone)} to ${JSON.stringify(box)}`;
      assert(Math.abs(box[side] - alone[side]) <= 3, `the route stays where it was: ${moved}`);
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
  await begin();
  await tap('Record');
  await tap('Start');
  await see('Pause');
  await feed(340, 345);
  await shell('cmd location set-location-enabled false');
  await see('Location is switched off: nothing is being recorded.');
  throw new Error('deliberate failure, to be taken out again (#187)');
  assert.match(await notifications(), /Location is off: nothing is being recorded/);
  await shell('cmd location set-location-enabled true');
  await feed(350, 355);
  assert.doesNotMatch(await notifications(), /Location is off/);
  assert.deepEqual(stateOf(await storedFixes()), [
    ...expected(340, 345, 0),
    ...expected(350, 355, 0),
  ]);
  const switched = (await storedEvents()).filter(({ kind }) => kind.startsWith('location'));
  assert.deepEqual(
    switched.map(({ kind }) => kind),
    ['locationOff', 'locationOn'],
  );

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
  await begin();
  await tap('Record');
  await tap('Start');
  await see('Pause');
  // Without a position nothing is kept, and the next recording starts in the same process.
  await tap('Stop');
  await see('Start');
  await tap('Start');
  await see('Pause');
  await feed(340, 345);
  await tap('Pause');
  await see('Resume');
  await tap('Resume');
  await see('Pause');
  await feed(350, 355);
  await tap('Stop');
  await see('Start');
  await tap('Recordings');
  // The newest is the first in the list.
  await tap('.*, (.* kilometres, .*|distance not calculated yet)');
  await tap('Share raw data');
  await see('The file will contain:');
  await screenshot('share-raw');
  const file = await rawFile();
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

/** Every kind with its fields, as ADR-1159 lists them. None can hold a position. */
const POWER = ['powerSave', 'locationMode', 'doze', 'lightDoze', 'screenOn'];
const GAP = ['lastFix', 'length', 'slept', 'satellites', 'power'];
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  locationOff: [],
  locationOn: [],
  storageFailed: [],
  storageWorks: ['late', 'lost'],
  receiverStarted: [],
  receiverStopped: [],
  noFix: GAP,
  fixesBack: GAP,
  power: POWER,
  processEnded: ['reason', 'status', 'endedAt'],
  pause: ['source'],
  limit: [],
};
const SATELLITES = ['visible', 'used', 'meanSignal', 'bestSignal', 'age'];
function checkFields(value: object, allowed: readonly string[]) {
  for (const [key, field] of Object.entries(value)) {
    assert(allowed.includes(key), `${key} is not one of ${allowed.join(', ')}`);
    if (key === 'power') checkFields(field, POWER);
    else if (key === 'satellites') checkFields(field, SATELLITES);
    else assert.notEqual(typeof field, 'object');
  }
}
const rawFile = async () =>
  JSON.parse(await shell(`cat /data/data/${APP}/cache/gpx-export/*/mkfa-*.json`));

test('a gap, battery saver and location switched off are noted with the app closed', async () => {
  await begin();
  await tap('Record');
  await tap('Start');
  await see('Pause');
  await feed(320, 325);
  const task = /taskId=(\d+)/.exec(await shell(`am stack list | grep ${APP}`))?.[1];
  assert(task, 'the app has a task');
  await shell(`am stack remove ${task}`);
  throw new Error('deliberate failure, to be taken out again (#187)');
  const lastFix = track[324]?.time;
  const isGap = ({ kind, value }: StoredEvent) => kind === 'noFix' && value['lastFix'] === lastFix;
  const before = await noted('the beginning of the gap', isGap);
  assert.equal(before.filter(isGap).length, 1);
  assert.equal(
    eventsOf(before, 'fixesBack').filter(({ value }) => value['lastFix'] === lastFix).length,
    0,
  );
  const start = before.find(isGap);
  assert(start && Number(start.value['length']) >= 5000);
  assert.deepEqual([powerOf(start)?.['powerSave'], powerOf(start)?.['screenOn']], [false, true]);

  // Android refuses battery saver while the device is charging.
  await shell('cmd battery unplug');
  try {
    await until('battery saver', async () => {
      // Again each time: the system may not have noticed yet that it is unplugged.
      await shell('cmd power set-mode 1');
      return eventsOf(await storedEvents(), 'power').at(-1)?.value['powerSave'] === true;
    });
    await feed(340, 345);
    const isEnd = ({ kind, value }: StoredEvent) =>
      kind === 'fixesBack' && value['lastFix'] === lastFix;
    const end = (await noted('the end of the gap', isEnd)).find(isEnd);
    assert(end);
    assert(Number(end.value['length']) >= Number(start.value['length']));
    assert(end.id > start.id && end.time >= start.time);
    assert.equal(powerOf(end)?.['powerSave'], true);
  } finally {
    await shell('cmd power set-mode 0');
    await shell('cmd battery reset');
  }
  await until(
    'battery saver to end',
    async () => eventsOf(await storedEvents(), 'power').at(-1)?.value['powerSave'] === false,
  );
  await shell('cmd location set-location-enabled false');
  await noted('location switched off', ({ kind }) => kind === 'locationOff');
  // The time of the track jumps ahead, but a gap is noted after 5 s of the phone's own time.
  await noted(
    'the gap without location',
    ({ kind, value }) => kind === 'noFix' && value['lastFix'] === track[344]?.time,
  );
  await shell('cmd location set-location-enabled true');
  await noted('location switched on', ({ kind }) => kind === 'locationOn');
  // 21 s after the last one: a gap also on the screen.
  await feed(365, 370);
  assert.deepEqual(stateOf(await storedFixes()), [
    ...expected(320, 325, 0),
    ...expected(340, 345, 0),
    ...expected(365, 370, 0),
  ]);

  await open();
  await see('Pause');
  await tap('Stop');
  await see('Start');
  const stored = await storedEvents();
  const openNewest = async () => {
    await tap('Recordings');
    await tap('.*, (.* kilometres, .*|distance not calculated yet)');
  };
  await openNewest();
  await see('No position received, .*, for 16 seconds\\. .*');
  const switchedOff =
    'No position received, .*, for 21 seconds\\. Location was switched off at .* and on again at .*';
  await see(switchedOff);
  await see('Without a position for 37 seconds in all: .*');
  // The list goes on below the edge of the screen.
  const scroll = () => shell('input swipe 360 1200 360 800 500');
  await scroll();
  await screenshot('gaps');
  try {
    await shell('settings put system font_scale 2.0');
    await shell(`am force-stop ${APP}`);
    await open();
    await openNewest();
    await see(switchedOff);
    await scroll();
    await screenshot('gaps-large-text');
  } finally {
    await shell('settings put system font_scale 1.0');
    await shell(`am force-stop ${APP}`);
    await open();
  }
  await openNewest();
  await tap('Share raw data');
  await see('The file will contain:');
  await see('• what can explain gaps, with times: .*');
  await screenshot('share-raw-events');
  const file = await rawFile();
  assert.equal(file.version, 1);
  const [segment] = file.segments;
  assert.deepEqual(
    file.events,
    stored.map((event) => ({ ...event, segment: segment.id })),
  );
  for (const { kind, value } of stored) {
    const fields = FIELDS[kind];
    assert(fields, `${kind} is a kind of ADR-1159`);
    checkFields(value, fields);
  }
  console.log(`${stored.length} events, ${JSON.stringify(file.events).length} bytes in the file`);
  await tap('Cancel');

  // The recordings are in the version that builds without events open.
  const [version] = await query<{ user_version: number }>('PRAGMA user_version');
  assert.equal(version?.user_version, 2);
  const recordings = await query<{ id: number }>('SELECT id FROM recording ORDER BY id');
  await tap('Delete recording');
  await tap('Delete');
  await see('Open GPX file');
  const left = await query<{ id: number }>('SELECT id FROM recording ORDER BY id');
  assert.equal(left.length, recordings.length - 1);
  const noting = await query<{ id: number }>(
    'SELECT DISTINCT recording_id AS id FROM event',
    EVENTS,
  );
  assert(noting.length > 0);
  for (const { id } of noting) assert(left.some((recording) => recording.id === id));
  await back();
  await see('Where am I');
});

test('events that cannot be written cost no fix', async () => {
  await begin();
  await shell(`am force-stop ${APP}`);
  // A directory in place of the file, so that it cannot be opened.
  await shell(`rm -f ${EVENTS}*; mkdir ${EVENTS}`);
  try {
    await open();
    await tap('Record');
    await tap('Start');
    await see('Pause');
    await feed(360, 370);
    await shell('cmd location set-location-enabled false');
    await see('Location is switched off: nothing is being recorded.');
    await shell('cmd location set-location-enabled true');
    await feed(375, 380);
    await tap('Pause');
    await see('Resume');
    await tap('Stop');
    await see('Start');
    assert.deepEqual(stateOf(await storedFixes()), [
      ...expected(360, 370, 0),
      ...expected(375, 380, 0),
    ]);
    await tap('Recordings');
    await tap('.*, (.* kilometres, .*|distance not calculated yet)');
    await tap('Share raw data');
    await see('The file will contain:');
    const file = await rawFile();
    assert.equal(file.events, null);
    assert.equal(file.fixes.length, 15);
    await tap('Cancel');
    await shell(`rmdir ${EVENTS}`);
    // The same process still has them, and writes them now.
    await tap('Share raw data');
    await see('• what can explain gaps, with times: .*');
    const kinds = (await rawFile()).events.map(({ kind }: StoredEvent) => kind);
    for (const kind of ['power', 'locationOff', 'locationOn', 'pause']) {
      assert(kinds.includes(kind), `${kind} was kept`);
    }
    await tap('Cancel');
  } finally {
    await shell(`[ ! -d ${EVENTS} ] || rmdir ${EVENTS}`);
  }
  await back();
  await see('Open GPX file');
  await back();
  await see('Where am I');
});

test('a damaged database is kept, and the recording goes on in a new one', async () => {
  const kept = DATABASE.replace('.db', '-damaged-1.db');
  const sum = async (path: string) => (await shell(`sha256sum ${path}`)).split(' ')[0];
  await begin();
  await tap('Record');
  await tap('Start');
  await see('Pause');
  await feed(320, 325);
  const newest = async () =>
    (await query<{ id: number }>('SELECT max(id) AS id FROM recording'))[0]?.id;
  const eventsOfRecording = async (id: number | undefined) =>
    (
      await query<{ count: number }>(
        `SELECT count(*) AS count FROM event WHERE recording_id = ${id}`,
        EVENTS,
      )
    )[0]?.count;
  const isPower = ({ kind }: StoredEvent) => kind === 'power';
  await noted('the power at the start', isPower);
  const first = await newest();
  const pid = await appPid();
  await shell(`kill -STOP ${pid}`);
  const notedBefore = await eventsOfRecording(first);
  assert(notedBefore, 'the recording has events');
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
  const second = await newest();
  assert(first && second && second > first, 'no id comes again');
  await noted('the power in the new recording', isPower);
  assert.equal(await eventsOfRecording(first), notedBefore, 'the events before are kept');
  await open();
  await see('Earlier recordings could not be opened.*');
  await see('Pause');
  await screenshot('damaged');
  await tap('Stop');
  await see('Start');
  await checkLargeNotice();
  await tap('Record');
  await tap('Hide the notice');
  await see('Start');
  await tap('Recordings');
  await see('Earlier recordings could not be opened.*');
  await see('.*, (.* kilometres, .*|distance not calculated yet)');
  await screenshot('damaged-list');
  assert.equal((await query('SELECT id FROM recording')).length, 1);
  assert.equal((await query<{ user_version: number }>('PRAGMA user_version'))[0]?.user_version, 2);
  await tap('.*, (.* kilometres, .*|distance not calculated yet)');
  await tap('Delete recording');
  await tap('Delete');
  await see('Open GPX file');
  assert.equal(await eventsOfRecording(second), 0, 'events go with their recording');
  assert.equal(await eventsOfRecording(first), notedBefore, 'those of the kept file stay');
  assert.equal(await sum(kept), damaged);
  await back();
  // For the tests of other files, which begin with a database of their own.
  await shell(`rm -f ${kept}*`);
});

test('no position of the track is in the log', async () =>
  assert.deepEqual(await positionsInLog(), []));
