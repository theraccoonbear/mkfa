/**
 * The list of recordings after an update from the first released schema, with
 * 1,000 recordings in it. Runs after recorder.e2e.mts or prepare.mts has
 * installed the app.
 */
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  APP,
  back,
  drawn,
  kill,
  open,
  positionsInLog,
  query,
  replaceDatabase,
  screenshot,
  see,
  shell,
  tap,
  until,
} from './device.mts';

const HOUR = 3_600_000;
const STEP = 1.5;
/** The newest one, of 4 hours. */
const LONG = 1000;
const secondsOf = (id: number) => (id === LONG ? 4 * 3600 : 60 + (id % 50));
const NOW = Date.UTC(2026, 5, 1, 12);
const startOf = (id: number) => NOW - (LONG + 1 - id) * 6 * HOUR;

/** Straight walks of 1.5 m/s in Devil's Lake State Park, one fix a second: computed, not recorded. */
const walk = Array.from({ length: 4 * 3600 + 1 }, (_, i) => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, i * STEP);
  assert(lat2 !== undefined && lon2 !== undefined);
  return [lat2, lon2] as const;
});

/** 1,000 finished recordings and one that was cut off. */
async function createDatabase(file: string) {
  await rm(file, { force: true });
  const database = new DatabaseSync(file);
  database.exec(await readFile(join(import.meta.dirname, 'schema-1.sql'), 'utf8'));
  const recording = database.prepare('INSERT INTO recording VALUES (?, ?, ?)');
  const segment = database.prepare("INSERT INTO segment VALUES (?, ?, 'START', ?, ?)");
  const fix = database.prepare(
    'INSERT INTO fix (segment_id, time, lat, lon, accuracy, altitude) VALUES (?, ?, ?, ?, 4, ?)',
  );
  database.exec('BEGIN');
  for (let id = 1; id <= LONG + 1; id++) {
    const start = startOf(id);
    const end = id > LONG ? null : start + secondsOf(id) * 1000;
    recording.run(id, start, end);
    segment.run(id, id, start, end);
    for (let i = 0; i <= secondsOf(id); i++) {
      const [lat, lon] = walk[i] ?? [];
      assert(lat !== undefined && lon !== undefined);
      // The long one climbs 1 cm a second, 144 m in all; the others have no altitude.
      fix.run(id, start + i * 1000, lat, lon, id === LONG ? 300 + i / 100 : null);
    }
  }
  database.exec('COMMIT');
  database.close();
}

interface Summary {
  readonly id: number;
  readonly summary_version: string | null;
  readonly distance: number | null;
  readonly duration: number | null;
}
const summaries = async () =>
  (
    await query<Summary>(
      'SELECT id, summary_version, distance, duration FROM recording WHERE ended_at IS NOT NULL',
    )
  ).filter(({ summary_version }) => summary_version !== null);
const schema = async () =>
  (
    await query<{ name: string; sql: string }>(
      "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite%' AND name <> 'android_metadata' ORDER BY name",
    )
  ).map(({ name, sql }) => ({ name, sql: sql.replace(/\s+/g, ' ') }));

test('an update keeps the recordings and lists them, newest first', async () => {
  const fresh = await schema();
  const file = join(import.meta.dirname, '../../../build/emulator/released.db');
  await createDatabase(file);
  await replaceDatabase(file);
  await open();
  await see('The recording was interrupted at .*');
  await tap('Recordings');
  await see('.*, 21\\.60 kilometres, 4 hours');
  await see('One recording is not finished.*');
  await screenshot('list');
  assert.deepEqual(await schema(), fresh, 'the schema is that of a new installation');
  const [version] = await query<{ user_version: number }>('PRAGMA user_version');
  assert.equal(version?.user_version, 2);
});

test('the numbers are complete after the app was killed in between', async () => {
  const some = await until('some numbers', async () => {
    const done = await summaries();
    return done.length > 0 && done;
  });
  await kill();
  console.log(`killed after ${some.length} or a few more of 1000 summaries`);
  await open();
  await tap('Recordings');
  const all = await until(
    'all numbers',
    async () => {
      const done = await summaries();
      return done.length === LONG && done;
    },
    300,
  );
  for (const { id, distance, duration } of all) {
    const expected = secondsOf(id) * STEP;
    // What distance() is held to against GeographicLib: 1e-6 and 1 mm a step.
    const error = Math.abs((distance ?? NaN) - expected);
    assert(error <= expected * 1e-6 + secondsOf(id) * 0.001, `recording ${id} is ${error} m off`);
    assert.equal(duration, secondsOf(id) * 1000);
  }
});

test('a recording opens on the map, and the back button leads to the list and the map', async () => {
  await tap('.*, 21\\.60 kilometres, 4 hours');
  await see('21\\.60 km|Distance 21\\.60 kilometres');
  await see('Delete recording');
  // Without the tile server, but some of its tiles are in the cache.
  await drawn('recording', 'any');
  await see('Moving time 4 hours');
  await see('Average 5\\.4 kilometres per hour, 11 minutes 7 seconds per kilometre');
  // Sea level itself changes a little along the way.
  await see('Climb 14\\d metres');
  await see('Elevation profile over 21\\.60 kilometres.*');
  await see('Kilometre 21, moving time 11 minutes 7 seconds, .*');
  await back();
  await see('.*, 21\\.60 kilometres, 4 hours');
  await back();
  await see('Where am I');
  await back();
  await until(
    'the app to be left',
    async () =>
      !(await shell('dumpsys activity activities | grep topResumedActivity')).includes(APP),
  );
  await open();
});

test('the screen about the app opens from the list, and the back button leads there', async () => {
  await tap('Recordings');
  await tap('About mkfa');
  await see('Mapper with Key Facilitated Ablation');
  await screenshot('about');
  await back();
  await see('.*, 21\\.60 kilometres, 4 hours');
  await back();
  await see('Where am I');
});

test('miles are chosen for every screen, and kept when the app ends', async () => {
  await tap('Recordings');
  await tap('Miles');
  await see('.*, 13\\.42 miles, 4 hours');
  await kill();
  await open();
  await tap('Recordings');
  await tap('.*, 13\\.42 miles, 4 hours');
  await see('Splits per mile');
  await tap('Kilometres');
  await see('Splits per kilometre');
  await back();
  await see('.*, 21\\.60 kilometres, 4 hours');
  await back();
  await see('Where am I');
});

test('deleting asks first and takes the fixes of that recording only', async () => {
  const fixes = () => query<{ n: number }>('SELECT count(*) AS n FROM fix');
  const [before] = await fixes();
  assert(before);
  await tap('Recordings');
  await tap('.*, 21\\.60 kilometres, 4 hours');
  await tap('Delete recording');
  await screenshot('delete');
  await tap('Keep');
  assert.deepEqual(await fixes(), [before]);
  await tap('Delete recording');
  await tap('Delete');
  await see('One recording is not finished.*');
  assert.deepEqual(await query(`SELECT id FROM recording WHERE id = ${LONG}`), []);
  assert.deepEqual(await query(`SELECT id FROM segment WHERE recording_id = ${LONG}`), []);
  assert.equal((await fixes())[0]?.n, before.n - (secondsOf(LONG) + 1));
  const [left] = await query<{ n: number }>('SELECT count(*) AS n FROM recording');
  assert.equal(left?.n, LONG, '999 finished ones and the unfinished one');
});

test('a recording is stopped from the list by way of the recorder, and then is in the list', async () => {
  await tap('Show it');
  await tap('Stop');
  await see('Start');
  await until('its numbers', async () => (await summaries()).some(({ id }) => id === LONG + 1));
});

test('no position is in the log', async () => assert.deepEqual(await positionsInLog(), []));
