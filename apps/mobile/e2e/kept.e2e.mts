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
import { icon } from './dated-stand-in.mts';
import {
  adb,
  airplane,
  APP,
  asked,
  back,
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
import { land, SERVICE } from './stand-in.mts';

const work = join(import.meta.dirname, '../../../build/emulator');
const PLACE = `/data/data/${APP}/cache/last-place`;
const STORE = `/data/data/${APP}/files/mbgl-offline.db`;
/** Where the panel below the map begins. */
const PANEL = 600;
const ROW = '\\d+\\.\\d km × \\d+\\.\\d km, \\d+\\.\\d MB';

/**
 * Waits until the land and the icons with their letters are drawn. Without letters the icons that
 * are in view would have 64 pixels each, 2,000 at the most.
 */
async function drawn(what: string) {
  let found: number[] = [];
  try {
    await until(what, async () => {
      found = await painted(PANEL, [land, icon]);
      const [area = 0, icons = 0] = found;
      return area > 720 * (PANEL - 180) * 0.5 && icons > 20_000;
    });
  } catch (error) {
    throw new Error(`${what}: land and icons have ${found.join(', ')} pixels`, { cause: error });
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

/**
 * Takes the description of the tiles out of MapLibre's store, while the app is not running.
 * MapLibre uses a stored one before it has asked for a newer one, and then it depends on the moment
 * from which week tiles are asked for.
 */
async function forgetDescription(): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'store-'));
  const copy = join(directory, 'store.db');
  try {
    await adb('pull', STORE, copy);
    // There when the app was ended while it wrote; SQLite then takes back what is unfinished.
    if ((await shell(`ls ${STORE}-journal 2>/dev/null || true`)) !== '') {
      await adb('pull', `${STORE}-journal`, `${copy}-journal`);
    }
    const database = new DatabaseSync(copy);
    try {
      const { changes } = database
        .prepare('DELETE FROM resources WHERE url = ?')
        .run(`${SERVICE}/planet`);
      assert.equal(changes, 1, 'the description of the tiles is not in the store');
      // Not for merging: without the kept map the test has to fail.
      database.exec('DELETE FROM regions');
    } finally {
      database.close();
    }
    await shell(`rm -f ${STORE}-journal`);
    await adb('push', copy, STORE);
    await shell(`chown $(stat -c %u:%g /data/data/${APP}) ${STORE}; chmod 600 ${STORE}`);
    await shell(`restorecon ${STORE}`);
  } finally {
    await rm(directory, { recursive: true });
  }
}

await airplane(true);
await shell(`am force-stop ${APP}`);
// Without what the tests before have left in MapLibre's cache.
await shell(`rm -f ${STORE} ${STORE}-journal`);
// Every start of the app begins there, as after somebody has looked at the place.
await writeFile(join(work, 'last-place'), JSON.stringify({ ...LANDMARKS.devilsLake, zoom: 13 }));
await adb('push', join(work, 'last-place'), PLACE);
await shell(`chown $(stat -c %u:%g /data/data/${APP}) ${PLACE}; restorecon ${PLACE}`);
const serve = await standIn(join(work, 'kept-tiles'));
let stop = () => {};
// Also after a failure: this process would wait for the stand-in.
after(() => stop());

test('the size is said before, and a lost connection while loading', async () => {
  stop = await serve({ week: 1, fewLetters: true });
  await airplane(false);
  await reachTiles();
  await open();
  await tap('Offline maps');
  await see('The area shown, .* km × .* km, in full detail: about \\d+ MB');
  await screenshot('kept-size');
  await tap('Keep this map');
  await see('Loading the map: \\d+%[\\s\\S]*No connection\\. It goes on by itself .*');
  await drawn('kept-interrupted');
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
  // So that only the kept map can draw the tiles of the first week.
  await forgetDescription();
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

test('the offline maps screen draws it without a connection, and deletes it', async () => {
  await tap('Offline maps');
  await see('No answer from the map server\\. Is there a connection\\?');
  await drawn('kept-list-offline');
  await tap('Delete this map');
  await tap('Delete');
  await see('A kept map also shows without a signal, .*');
  assert.equal(await stored('SELECT count(*) FROM regions'), 0);
  await back();
  await see('Where am I');
});

test('no position is in the log', async () => assert.deepEqual(await positionsInLog(), []));
