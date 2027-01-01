/**
 * Lists of saved places from a Google Takeout export (ADR-1210), without a connection. Runs after
 * recorder.e2e.mts or prepare.mts has installed the app. All places are made up.
 */
import { strToU8, zipSync } from 'fflate';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  adb,
  airplane,
  APP,
  back,
  bounds,
  DATABASE,
  instrument,
  kill,
  open,
  positionsInLog,
  query,
  screenshot,
  see,
  shell,
  tap,
} from './device.mts';

const PLACES = DATABASE.replace('recordings.db', 'places.db');
const HEADER = 'Title,Note,URL,Tags,Comment';
const addressOf = (name: string, cid: string) =>
  `https://www.google.com/maps/place/${name}/data=!4m2!3m1!1s0x0:0x${cid}`;
const WANTED = `${HEADER}\r\nHidden Grove,"Quiet bench,\r\nby the water",${addressOf('Hidden+Grove', 'abc123def')},,\r\nSmall Cafe,,${addressOf('Small+Cafe', 'abc123fed')},,\r\n`;
const LAKES = `${HEADER}\nHidden Grove,,${addressOf('Hidden+Grove', 'abc123def')},,\n`;
const ARCHIVE = zipSync({
  'Takeout/archive_browser.html': strToU8('<html></html>'),
  'Takeout/Saved/Want to go.csv': strToU8(WANTED),
});

/** Leaves a file on the device. */
async function put(name: string, content: string | Uint8Array, directory = '/data/local/tmp') {
  const file = join(import.meta.dirname, '../../../build/emulator', name);
  await writeFile(file, content);
  await adb('push', file, `${directory}/${name}`);
  await shell(`chmod 644 ${directory}/${name}`);
  return `${directory}/${name}`;
}

const stored = async () =>
  (
    await query<{ list: string; place: number; note: string | null }>(
      `SELECT list.name AS list, place_id AS place, note FROM membership
        JOIN list ON list.id = list_id ORDER BY membership.id`,
      PLACES,
    )
  ).map((row) => ({ ...row }));

await airplane(true);
await open();

test('an archive that is shared is shown, stored when asked to, and there after a restart', async () => {
  try {
    await instrument('Offer', {
      file: await put('takeout.zip', ARCHIVE),
      type: 'application/zip',
      share: '1',
      text: '2 places',
      tap: 'Store 1 list',
      then: 'Want to go, 2 places',
    });
  } finally {
    await screenshot('places');
  }
  await kill();
  await open();
  await tap('Saved places');
  await tap('Want to go.*');
  await see('Hidden Grove');
  await see('Open in Google Maps');
  await screenshot('place-list');
});

test('a CSV file that is opened has the name of the file, and cancelling stores nothing', async () => {
  const before = await stored();
  const offer = {
    file: await put('Lakes.csv', LAKES),
    type: 'text/csv',
    text: 'Lakes',
  };
  await instrument('Offer', { ...offer, tap: 'Cancel', then: 'Open export' });
  assert.deepEqual(await stored(), before);
  // This text is there only once the list is stored. The tree of views can still have the button
  // "Open export" from before the file was offered.
  await instrument('Offer', { ...offer, tap: 'Store 1 list', then: 'Lakes, 1 place' });
  const after = await stored();
  assert.deepEqual(after.slice(0, 2), before);
  assert.deepEqual(after.slice(2), [{ list: 'Lakes', place: before[0]?.place, note: null }]);
});

test('a damaged archive is refused in plain words', async () => {
  await instrument('Offer', {
    file: await put('cut.zip', ARCHIVE.slice(0, -30)),
    type: 'application/zip',
    text: 'The archive is damaged or incomplete\\. Download it again\\.',
  });
  await tap('Close');
});

test('an archive is chosen with the file picker', async () => {
  await put('chosen.zip', ARCHIVE, '/sdcard/Download');
  await shell('content call --uri content://media --method scan_volume --arg external_primary');
  await tap('Open export');
  try {
    const { left, top, right, bottom } = await bounds('chosen\\.zip');
    await shell(`input tap ${Math.round((left + right) / 2)} ${Math.round((top + bottom) / 2)}`);
    await see('Already stored, with 2 places\\. Choose it to replace it\\.');
  } finally {
    await screenshot('places-picked');
    await shell('rm -f /sdcard/Download/chosen.zip');
  }
  await back();
  await see('Open export');
});

test('no name, note or address of a place is in the log', async () => {
  const isLeak = (line: string) =>
    /Hidden.Grove|Small.Cafe|Quiet bench|abc123def|abc123fed/i.test(line);
  assert.deepEqual(await positionsInLog(isLeak), []);
});

test('all lists are deleted, and the recordings stay', async () => {
  const recordings = await query('SELECT id FROM recording');
  await tap('Delete all lists');
  await tap('Delete');
  await see('Your lists from Google Maps can be shown here.*');
  assert.deepEqual(await stored(), []);
  assert.deepEqual(await query('SELECT id FROM recording'), recordings);
  await airplane(false);
  await shell(`am force-stop ${APP}`);
});
