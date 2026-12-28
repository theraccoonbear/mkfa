/**
 * The cone that shows which way the phone faces, by sensors of the emulator that are set here. Runs
 * after land.e2e.mts, which has allowed the app the location.
 */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  adb,
  airplane,
  APP,
  back,
  instrument,
  open,
  painted,
  read,
  screenshot,
  see,
  shell,
  tap,
  until,
} from './device.mts';
import { land } from './stand-in.mts';

const TRACK = '/data/local/tmp/facing.csv';
/** Where the panel below the map begins. */
const PANEL = 600;
/** The cone's fill, 0.3 of #1864ab, on the map without tiles and on those of the stand-in. */
const FILLS = [[0xf1, 0xef, 0xea], land].map((ground) =>
  [0x18, 0x64, 0xab].map((blue, i) => 0.3 * blue + 0.7 * (ground[i] ?? 0)),
);

/**
 * In the sea off Antarctica, from the test values that NOAA publishes with the World Magnetic Model
 * of 2025: north lies 33 degrees to the right of where the needle points. Tesla times a million.
 */
const PLACE = { lat: -66.0001, lon: 17.0001 };
const FIELD = { horizontal: 18.15, down: -30.88 };

const sensor = (name: string, values: readonly number[]) =>
  adb('emu', 'sensor', 'set', name, values.map((value) => value.toFixed(3)).join(':'));
/** Lays the phone flat with its top edge that many degrees to the right of the needle. */
async function lay(degrees: number, strength = 1) {
  const angle = (degrees * Math.PI) / 180;
  const { horizontal, down } = FIELD;
  await sensor('acceleration', [0, 0, 9.81]);
  await sensor(
    'magnetic-field',
    [-horizontal * Math.sin(angle), horizontal * Math.cos(angle), -down].map((v) => v * strength),
  );
}
/** Stands still for some seconds. */
async function stand(seconds: number) {
  const now = Date.now();
  const rows = Array.from(
    { length: seconds },
    (_, i) => `${now + i * 1000},${PLACE.lat},${PLACE.lon},4,,,,`,
  );
  const file = join(import.meta.dirname, '../../../build/emulator/facing.csv');
  await writeFile(file, rows.join('\n'));
  await adb('push', file, TRACK);
  await shell(`chmod 644 ${TRACK}`);
  await instrument('Feed', { track: TRACK, from: '0', to: String(rows.length) });
}
const cone = async () => Math.max(...(await painted(PANEL, FILLS)));
/** By the app's user: the report has the name of its class, which the release build shortens. */
const user = await shell(`stat -c %u /data/data/${APP}`);
/** Whether the app is among those who listen to sensors now, by Android's report. */
async function listening(): Promise<boolean> {
  const report = await shell('dumpsys sensorservice');
  const now = /open event connections([\s\S]*?)(?:Previous Registrations|$)/.exec(report)?.[1];
  assert(now !== undefined, `no connections in ${report.slice(-2000)}`);
  return new RegExp(`\\buid ${user}\\b`).test(now);
}
const quiet = (what: string) => until(what, async () => !(await listening()), 5);

await airplane(true);
await shell(`am force-stop ${APP}`);
await stand(0);
// As the emulator has them at first: upright, with its back to the needle's north.
after(async () => {
  await sensor('acceleration', [0, 9.77, 0.81]);
  await sensor('magnetic-field', [0, 9.9, -47.7]);
});

test('a cone shows where the phone faces, by true north', async () => {
  // North-east by the needle, and 12 degrees by true north.
  await lay(45);
  await open();
  await tap('Record');
  await tap('Start');
  await see('Pause');
  assert.equal(await listening(), false, 'nobody listens before there is a position');
  await stand(6);
  try {
    await until('the cone', async () => (await cone()) > 2000, 8);
  } finally {
    await screenshot('facing-north');
  }
  await read('Facing north');
});

test('the sensors rest in the background, with the screen off and on another screen', async () => {
  const listens = async () => {
    await stand(3);
    await until('the app to listen', listening, 5);
  };
  await listens();
  await shell('input keyevent HOME');
  await quiet('rest in the background');
  await open();
  await listens();
  await shell('input keyevent SLEEP');
  await quiet('rest with the screen off');
  await shell('input keyevent WAKEUP');
  await shell('wm dismiss-keyguard');
  await listens();
  await tap('Recordings');
  await quiet('rest on another screen');
  await back();
  await tap('Record');
  await see('Pause');
});

test('after a turn the cone points elsewhere', async () => {
  // The app listens anew after a pause without positions, and so does not wait for the filter.
  await until('rest without positions', async () => !(await listening()), 30);
  await lay(125);
  await stand(6);
  try {
    await until('the cone', async () => (await cone()) > 2000, 8);
  } finally {
    await screenshot('facing-east');
  }
  await read('Facing east');
});

test('a magnet takes the cone away, and the app says why', async () => {
  await lay(125, 2.5);
  await stand(8);
  try {
    assert.equal(await cone(), 0);
  } finally {
    await screenshot('facing-magnet');
  }
  await read('Compass not reliable\\..*');
  await tap('Stop');
  await see('Start');
  await back();
  await see('Where am I');
});

test('neither the place nor the direction is in the log', async () => {
  const log = await adb('logcat', '-d', '-b', 'main,system,crash,events');
  assert(log.includes(APP), 'the log covers the app');
  assert.deepEqual(
    log.split('\n').filter((line) => /66\.0001|17\.0001|Facing (north|east)/.test(line)),
    [],
  );
});
