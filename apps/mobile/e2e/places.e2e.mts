/**
 * Lists of saved places from a Google Takeout export (ADR-1210), without a connection. Runs after
 * recorder.e2e.mts or prepare.mts has installed the app. All places are made up.
 */
import { strToU8, zipSync } from 'fflate';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  airplane,
  APP,
  back,
  bounds,
  coloured,
  instrument,
  kill,
  open,
  PLACES,
  positionsInLog,
  put,
  query,
  screenshot,
  see,
  shell,
  tap,
  until,
} from './device.mts';

const HEADER = 'Title,Note,URL,Tags,Comment';
const addressOf = (name: string, cid: string) =>
  `https://www.google.com/maps/place/${name}/data=!4m2!3m1!1s0x0:0x${cid}`;
const WANTED = `${HEADER}\r\nHidden Grove,"Quiet bench,\r\nby the water",${addressOf('Hidden+Grove', 'abc123def')},,\r\nSmall Cafe,,${addressOf('Small+Cafe', 'abc123fed')},,\r\n`;
const LAKES = `${HEADER}\nHidden Grove,,${addressOf('Hidden+Grove', 'abc123def')},,\n`;
const ARCHIVE = zipSync({
  'Takeout/archive_browser.html': strToU8('<html></html>'),
  'Takeout/Saved/Want to go.csv': strToU8(WANTED),
});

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

/** Public places with their positions, from PAD-US and Wikivoyage, which the file credits. */
const reference = JSON.parse(
  readFileSync(
    new URL('../../../scripts/research/place-data-reference.json', import.meta.url),
    'utf8',
  ),
) as { test: { name?: string; lat: number; lon: number }[] };
const LANDMARKS = [
  { name: 'Seward Cafe', lat: 44.9626, lon: -93.2412 },
  { name: 'Wrigley Field', lat: 41.9484, lon: -87.6553 },
  ...reference.test.filter(({ name }) => name !== undefined && !/[",]/.test(name)).slice(0, 60),
];

test('kinds are looked up on the phone without a connection, and kept', async () => {
  const rows = LANDMARKS.map(
    ({ name, lat, lon }) =>
      `${name},,"https://www.google.com/maps/search/?api=1&query=${lat},${lon}",,`,
  );
  await instrument('Offer', {
    file: await put('Landmarks.csv', `${HEADER}\n${rows.join('\n')}\n`),
    type: 'text/csv',
    text: 'Landmarks',
    tap: 'Store 1 list',
    then: 'Landmarks, .*',
  });
  const since = Date.now();
  const lookups = () =>
    query<{ title: string; state: string; kinds: string | null; tried_at: number }>(
      `SELECT title, state, kinds, tried_at FROM membership JOIN list ON list.id = list_id
        JOIN lookup ON lookup.place_id = membership.place_id
        LEFT JOIN fact ON fact.place_id = membership.place_id AND source = 'data'
        WHERE list.name = 'Landmarks' ORDER BY membership.id`,
      PLACES,
    );
  const places = (await stored()).filter(({ list }) => list === 'Landmarks').length;
  const found = await until(
    'the kinds of all places',
    async () => {
      const rows = await lookups();
      return rows.length === places && rows;
    },
    300,
  );
  const tried = found.map(({ tried_at }) => tried_at);
  console.log(
    `looked up ${places} places, seen after ${Date.now() - since} ms;`,
    `first to last stored: ${Math.max(...tried) - Math.min(...tried)} ms`,
  );
  const [cafe, field] = found;
  assert.deepEqual([cafe?.title, cafe?.state], ['Seward Cafe', 'matched']);
  assert.deepEqual(JSON.parse(cafe?.kinds ?? ''), ['cafe']);
  assert.deepEqual([field?.title, field?.state], ['Wrigley Field', 'outside']);

  await kill();
  await open();
  await tap('Saved places');
  await tap('Landmarks, .*');
  await see('Found as “Seward Cafe” in the data of Overture Maps\\.');
  await screenshot('place-kinds');
  assert.deepEqual(await lookups(), found);
  await back();
  await see('Open export');
});

test('a list is crossed with a kind, without a connection', async () => {
  const [known] = await query<{ cafes: number }>(
    `SELECT count(DISTINCT membership.place_id) AS cafes FROM membership
      JOIN list ON list.id = list_id JOIN fact ON fact.place_id = membership.place_id
      WHERE list.name = 'Landmarks' AND kinds LIKE '%"cafe"%'`,
    PLACES,
  );
  const cafes = known?.cafes ?? 0;
  assert.ok(cafes > 0 && cafes < LANDMARKS.length);
  await tap('Cross lists with kinds');
  await see('In the lists');
  // The screen with the lists lies under this one, and has the name too.
  await instrument('Screen', { text: 'Landmarks', tap: '1', last: '1' });
  await see('✓ Landmarks');
  await tap('Cafés');
  try {
    await see(`${cafes} places?`);
    await see(
      'Only a suggestion: \\d+ · Kind not known: \\d+ · Outside Minnesota and Wisconsin: [1-9]\\d*',
    );
    await screenshot('places-crossed');
    await tap('Seward Cafe');
    await see('In Landmarks');
    await tap('Outside Minnesota and Wisconsin: .*');
    await see('Wrigley Field');
  } finally {
    await screenshot('places-crossed-open');
  }
  await back();
  await see('Open export');
});

test('a suggestion is confirmed with one tap, and kind and position are set by hand', async () => {
  // Without an address, as a place that was shared: a name alone is never more than a guess.
  await instrument('Offer', {
    file: await put('Later.csv', `${HEADER}\nSeward Cafe,,,,\nZyzzyva Qwertz,,,,\n`),
    type: 'text/csv',
    text: 'Later',
    tap: 'Store 1 list',
    then: 'Later, 2 places',
  });
  const said = async () =>
    (
      await query<{ title: string; field: string; value: string }>(
        `SELECT title, field, value FROM correction
          JOIN membership ON membership.place_id = correction.place_id
          JOIN list ON list.id = list_id WHERE list.name = 'Later' ORDER BY membership.id, field`,
        PLACES,
      )
    ).map(({ title, field, value }) => [title, field, JSON.parse(value) as unknown] as const);
  await until(
    'the lookup',
    async () =>
      (
        await query(
          `SELECT state FROM lookup JOIN membership ON membership.place_id = lookup.place_id
            JOIN list ON list.id = list_id WHERE list.name = 'Later'`,
          PLACES,
        )
      ).length === 2,
    120,
  );
  await tap('Later, 2 places');
  try {
    await tap('Yes, it is “Seward Cafe”');
    await see('You confirmed that it is “Seward Cafe” in the data of .*');
    const [match] = await said();
    assert.deepEqual(match?.slice(0, 2), ['Seward Cafe', 'match']);
    // The position in Wikivoyage, to about 500 m.
    const { lat, lon } = match?.[2] as { lat: number; lon: number };
    assert(Math.abs(lat - 44.9626) < 0.005 && Math.abs(lon + 93.2412) < 0.005);
    await screenshot('place-confirmed');
    await tap('Undo the correction');
    await see('It is as it was before\\.');
    assert.deepEqual(await said(), []);
    await tap('Yes, it is “Seward Cafe”');
    await see('You confirmed that it is .*');

    await tap('Correct: Zyzzyva Qwertz');
    await tap('Place to hike');
    await see('✓ Place to hike');
    await screenshot('place-correct');
    await tap('Save the kind');
    await see('The kind is the one you chose\\.');
    await tap('Correct: Zyzzyva Qwertz');
    await tap('Set it on the map');
    await see('Where is “Zyzzyva Qwertz”\\?');
    await shell('input tap 360 400');
    await screenshot('place-placing');
    await tap('It is here');
    await see('Zyzzyva Qwertz: position set\\.');
  } finally {
    await screenshot('place-corrected');
  }
  const before = await said();
  assert.deepEqual(
    before.map(([title, field]) => [title, field]),
    [
      ['Seward Cafe', 'match'],
      ['Zyzzyva Qwertz', 'kinds'],
      ['Zyzzyva Qwertz', 'position'],
    ],
  );
  assert.deepEqual(before[1]?.[2], ['hike']);
  await kill();
  await open();
  await tap('Saved places');
  await tap('Later, 2 places');
  await see('The kind is the one you chose\\. You set the position\\.');
  await see('You confirmed that it is “Seward Cafe” in the data of .*');
  assert.deepEqual(await said(), before);
  await back();
  await see('Open export');
});

/** Raspberry, which fills the symbols of saved places. */
const SYMBOL = [0xa6, 0x1e, 0x4d];
/**
 * Where "Show all" puts a single place, in pixels, of which the map has two for each point: in the
 * middle (as in kept.e2e.mts), and 36 points lower because of what covers the top.
 */
const PLACE = [360, 333 + 72] as const;
const around = (reach: number): [number, number, number, number] =>
  [...[PLACE[0] - reach, PLACE[1] - reach], ...[PLACE[0] + reach, PLACE[1] + reach]] as [
    number,
    number,
    number,
    number,
  ];

test('a place is on the map without a connection, opens with a tap, and is hidden again', async () => {
  const url = 'https://www.google.com/maps/search/?api=1&query=41.8827,-87.6233';
  await instrument('Offer', {
    file: await put('Sculpture.csv', `${HEADER}\nCloud Gate,Go early,"${url}",,\n`),
    type: 'text/csv',
    text: 'Sculpture',
    tap: 'Store 1 list',
    then: 'Sculpture, .*',
  });
  await kill();
  await open();
  await tap('Saved places');
  await tap('Cross lists with kinds');
  await see('In the lists');
  await instrument('Screen', { text: 'Sculpture', tap: '1', last: '1' });
  await see('1 place');
  await tap('Show on the map');
  try {
    await see('None of 1 saved place here');
    await tap('Show all');
    await see('1 saved place here');
    // A disc of 15 pixels around a white middle of 6 has 594.
    await until('the symbol', async () => (await coloured(around(20), SYMBOL)) > 400);
    await screenshot('places-map');
    await shell(`input tap ${PLACE.join(' ')}`);
    await see('Cloud Gate');
    await see('In Sculpture\\nGo early');
    await see('Whose land is this\\?');
    await screenshot('places-map-open');
    // Still open: asking about the land would have closed it. What is missing cannot be looked for
    // here, because the test tool then writes all that is on the screen into the log.
    await see('Cloud Gate');
    await tap('Hide');
    await see('Who owns this land\\?');
    await until('no symbol', async () => (await coloured(around(20), SYMBOL)) === 0);
  } finally {
    await screenshot('places-map-end');
  }
});

test('many places are grouped on the map, and the list has those of its area', async () => {
  const [row] = await query<{ places: number }>(
    `SELECT count(*) AS places FROM membership JOIN list ON list.id = list_id
      WHERE list.name = 'Landmarks'`,
    PLACES,
  );
  const places = row?.places ?? 0;
  assert.ok(places > 50);
  await tap('Saved places');
  await tap('Cross lists with kinds');
  await see('✓ Sculpture');
  await instrument('Screen', { text: 'Sculpture', tap: '1', last: '1' });
  await instrument('Screen', { text: 'Landmarks', tap: '1', last: '1' });
  await see(`${places} places`);
  await tap('Show on the map');
  try {
    await see(`None of ${places} saved places here`);
    await tap('Show all');
    await see(`${places} saved places here`);
    await until('the groups', async () => (await coloured([0, 180, 720, 600], SYMBOL)) > 2000);
  } finally {
    await screenshot('places-groups');
  }
  await tap('List');
  await tap('Only in the area that the map shows');
  await see(`${places} places in the area of the map`);
  await screenshot('places-area');
  await back();
  await see('Open export');
});

test('no name, note or address of a place is in the log', async () => {
  const isLeak = (line: string) =>
    /Hidden.Grove|Small.Cafe|Seward.Cafe|Wrigley|Quiet bench|Cloud.Gate|Go early|Zyzzyva|abc123def|abc123fed/i.test(
      line,
    );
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
