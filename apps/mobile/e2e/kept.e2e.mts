/**
 * Keeping the map of an area: loaded with a connection that breaks and an app that is closed,
 * then shown without a connection. Runs after recorder.e2e.mts has installed the app.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { LANDMARKS } from '../../../server/test/land/landmarks.ts';
import { icon, label } from './dated-stand-in.mts';
import {
  adb,
  airplane,
  APP,
  asked,
  back,
  instrument,
  kill,
  open,
  painted,
  positionsInLog,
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
const TRACK = '/data/local/tmp/kept.csv';
const STORE = `/data/data/${APP}/files/mbgl-offline.db`;
/** Where the panel below the map begins. */
const PANEL = 600;
const ROW = '\\d+\\.\\d km × \\d+\\.\\d km, \\d+\\.\\d MB';

/** Stands at Devil's Lake for some seconds. */
async function stand(seconds: number) {
  const { lat, lon } = LANDMARKS.devilsLake;
  const now = Date.now();
  const rows = Array.from({ length: seconds }, (_, i) => `${now + i * 1000},${lat},${lon},5,,,,`);
  await writeFile(join(work, 'kept.csv'), rows.join('\n'));
  await adb('push', join(work, 'kept.csv'), TRACK);
  await shell(`chmod 644 ${TRACK}`);
  await instrument('Feed', { track: TRACK, from: '0', to: String(seconds) });
}

/** The first screen begins there from then on. */
async function goThere() {
  await see('Tap the map or press .*');
  await tap('Where am I');
  await see('Waiting for the position.*');
  await stand(3);
  await see('Position found, accurate to about 5 m\\.');
}

/** Waits until the land, the icons and the letters of the map are drawn. */
async function drawn(what: string) {
  let found: number[] = [];
  try {
    await until(what, async () => {
      found = await painted(PANEL, [land, icon, label]);
      const [area = 0, icons = 0, letters = 0] = found;
      return area > 720 * (PANEL - 180) * 0.5 && icons > 300 && letters > 300;
    });
  } catch (error) {
    throw new Error(`${what}: land, icons and letters have ${found.join(', ')} pixels`, {
      cause: error,
    });
  } finally {
    await screenshot(what.replaceAll(' ', '-'));
  }
}

/** One number from MapLibre's store. */
async function stored(sql: string): Promise<unknown> {
  const directory = await mkdtemp(join(tmpdir(), 'store-'));
  try {
    await adb('pull', STORE, join(directory, 'store.db'));
    const database = new DatabaseSync(join(directory, 'store.db'));
    try {
      return Object.values(database.prepare(sql).get() ?? {})[0];
    } finally {
      database.close();
    }
  } finally {
    await rm(directory, { recursive: true });
  }
}

await airplane(true);
await shell(`am force-stop ${APP}`);
// Without what the tests before have left in MapLibre's cache.
await shell(`rm -f ${STORE} ${STORE}-journal`);
await shell(`pm grant ${APP} android.permission.ACCESS_COARSE_LOCATION`);
await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`);
// Replaces the emulator's own GPS.
await stand(0);
const serve = await standIn(join(work, 'kept-tiles'));
let stop = () => {};
// Also after a failure: this process would wait for the stand-in.
after(() => stop());

test('the size is said before, and a lost connection while loading', async () => {
  stop = await serve({ week: 1, fewLetters: true });
  await airplane(false);
  await reachTiles();
  await open();
  await goThere();
  await tap('Offline maps');
  await see('The area shown, .* km × .* km, in full detail: about \\d+ MB');
  await drawn('kept-before');
  await tap('Keep this map');
  await see('Loading the map: \\d+%[\\s\\S]*No connection\\. It goes on by itself .*');
  await screenshot('kept-interrupted');
});

test('after the app was closed the download goes on by itself, to its end', async () => {
  await kill();
  stop();
  stop = await serve({ week: 1 });
  await open();
  await tap('Offline maps(: \\d+%)?');
  // MapLibre itself has waited longer and longer before it asked again.
  await see(ROW)
    .catch(() => see(ROW))
    .catch(() => see(ROW));
  await see('Together \\d+\\.\\d MB on this phone, .*');
  await screenshot('kept');
});

test('the kept map shows when the server has other tiles that do not arrive', async () => {
  stop();
  await kill();
  stop = await serve({ week: 2, noTiles: true });
  await open();
  await until('the tiles of the new week', async () =>
    asked.some((line) => line.includes('/planet/week-2/')),
  );
  await drawn('kept-new-week');
});

test('without a connection it is drawn after a restart, with letters and icons', async () => {
  stop();
  await airplane(true);
  await kill();
  await open();
  await drawn('kept-offline');
  await assert.rejects(see('Parts of the map are not available\\.|The map is not available\\.'));
});

test('a kept map can be deleted', async () => {
  await tap('Offline maps');
  await see('No answer from the map server\\. Is there a connection\\?');
  await screenshot('kept-list-offline');
  await tap('Delete this map');
  await tap('Delete');
  await see('A kept map also shows without a signal, .*');
  assert.equal(await stored('SELECT count(*) FROM regions'), 0);
  await back();
  await see('Where am I');
});

test('no position is in the log', async () => assert.deepEqual(await positionsInLog(), []));
