/**
 * Keeping the map of an area: loaded with a connection that breaks and an app that is closed,
 * then shown without a connection. Runs after recorder.e2e.mts or prepare.mts
 * has installed the app.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { LANDMARKS } from '../../../server/test/land/landmarks.ts';
import { icon, named, NAMED_AT } from './dated-stand-in.mts';
import {
  adb,
  airplane,
  APP,
  asked,
  back,
  kill,
  open,
  painted,
  PLACES,
  positionsInLog,
  query,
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

/** Web Mercator, as shares of the side of the world's map, and back. */
const toWorld = ({ lat, lon }: { lat: number; lon: number }) => {
  const sine = Math.sin((lat * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)] as const;
};
const latitudeAt = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

const members = (where = 'true') =>
  query<{ name: string | null; source: string; lat: number; lon: number; kinds: string | null }>(
    `SELECT place.name, source, lat, lon, kinds FROM membership
      JOIN place ON place.id = membership.place_id JOIN fact ON fact.place_id = place.id
      WHERE source IN ('map', 'user') AND ${where} ORDER BY membership.id`,
    PLACES,
  );

test('without a connection a named place and a held point of the kept map are saved', async () => {
  // The map has 666 of 1280 pixels, two for each point of MapLibre's, and tiles of 512 points.
  const middle = [360, 333] as const;
  const centre = toWorld(LANDMARKS.devilsLake);
  const tiles = 2 ** 13;
  const nearest = centre.map((at) => {
    const within = at * tiles;
    const all = [-1, 0, 1].flatMap((next) =>
      NAMED_AT.map((share) => Math.floor(within) + next + share),
    );
    return all.reduce((best, one) =>
      Math.abs(one - within) < Math.abs(best - within) ? one : best,
    );
  });
  const [x, y] = nearest.map((at, i) =>
    Math.round((middle[i] ?? 0) + (at - (centre[i] ?? 0) * tiles) * 1024),
  );
  // The emulator has a keyboard of its own, which would keep the one on the screen away.
  await shell('settings put secure show_ime_with_hard_keyboard 1');
  await shell(`input tap ${x} ${y}`);
  try {
    await see(named.name);
    await see('Place to hike · .*');
    await tap('New list');
    await see('Name of the list');
    await shell('input text Trips');
    await screenshot('save-typing');
    await tap('Make list');
    await see('Saved to “Trips”\\.');
    // Gone while something is typed.
    await see('Where am I');
  } finally {
    await screenshot('save-named');
    await shell('settings delete secure show_ime_with_hard_keyboard');
  }
  await shell('input swipe 300 240 300 240 1500');
  await see('Save this point');
  await tap('Trips');
  await see('Saved to “Trips”\\.');
  await screenshot('save-held');

  const [ridge, point] = await members();
  const [column = 0, row = 0] = nearest;
  assert(ridge && point);
  assert.deepEqual([ridge.name, ridge.source, ridge.kinds], [named.name, 'map', '["hike"]']);
  assert(Math.abs(ridge.lon - ((column / tiles) * 360 - 180)) < 1e-5, `longitude ${ridge.lon}`);
  assert(Math.abs(ridge.lat - latitudeAt(row / tiles)) < 1e-5, `latitude ${ridge.lat}`);
  assert.deepEqual([point.name, point.source, point.kinds], [null, 'user', null]);
  const [east, south] = toWorld(point);
  // Two pixels: where a finger is, is rounded on the way.
  assert(Math.abs((east - centre[0]) * tiles * 1024 - (300 - middle[0])) < 2, `at ${point.lon}`);
  assert(Math.abs((south - centre[1]) * tiles * 1024 - (240 - middle[1])) < 2, `at ${point.lat}`);
});

test('a place is taken out of its list and put back, also after a restart', async () => {
  const there = () => members('removed_at IS NULL');
  await tap('Saved places');
  await tap('Trips, 2 places');
  await tap(`Take out of the list: ${named.name}`);
  await see(`Taken out of this list: ${named.name}\\.`);
  assert.equal((await there()).length, 1);
  await tap('Undo');
  await see('Put back\\.');
  assert.equal((await there()).length, 2);
  await see('The kind is from the map\\.');
  await screenshot('save-list');
  await tap(`Take out of the list: ${named.name}`);
  await see(`Taken out of this list: ${named.name}\\.`);
  await see('Undo');
  await kill();
  await open();
  await tap('Saved places');
  await tap('Trips, 1 place');
  await see('Point at .*');
  // It was looked up like the places of an export.
  await see('Kind not known: not found in the place data\\.');
  await tap('Delete this list');
  await tap('Delete');
  // Only said once no list is left.
  await see('Your lists from Google Maps can be shown here\\. .*');
  assert.equal((await members()).length, 0);
  await back();
  await see('Where am I');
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

test('no name of a saved place is in the log', async () => {
  assert.deepEqual(await positionsInLog((line) => line.includes(named.name)), []);
});
