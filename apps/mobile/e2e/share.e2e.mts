import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import {
  airplane,
  APP,
  appPid,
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
} from './device.mts';

// Sharing a place from Google Maps (ADR-1215). All places and links are made up, and the form of
// the text is a guess until it has been seen on a phone (#218).
const HEADER = 'Title,Note,URL,Tags,Comment';
const LISTS = zipSync({
  'Takeout/Saved/Hikes.csv': strToU8(`${HEADER}\nFirst Hike,,,,\n`),
  'Takeout/Saved/Food.csv': strToU8(`${HEADER}\nFirst Cafe,,,,\n`),
});
const textOf = (name: string, id: string) =>
  `${name}\n(608) 555-0100\nhttps://maps.app.goo.gl/${id}?g_st=ac`;
const BAKERY = textOf('Example Bakery', 'ShareTest1');
const BLUFF = textOf('Example Bluff', 'ShareTest2');

const shared = async () =>
  (
    await query<{ list: string; text: string }>(
      `SELECT list.name AS list, text FROM membership JOIN list ON list.id = list_id
        WHERE membership.origin = 'share' AND removed_at IS NULL ORDER BY membership.id`,
      PLACES,
    )
  ).map(({ list, text }) => [list, text]);

/** Counts what an app sends to the address that Google's names have on this device. */
async function countRequests() {
  const hosts = '/data/local/tmp/share-hosts';
  const names = 'maps.app.goo.gl goo.gl maps.google.com www.google.com google.com';
  await shell(`echo '127.0.0.1 localhost ${names}' > ${hosts}; chmod 644 ${hosts}`);
  await shell(`chcon u:object_r:system_file:s0 ${hosts}; mount --bind ${hosts} /system/etc/hosts`);
  const uid = /userId=(\d+)/.exec(await shell(`dumpsys package ${APP}`))?.[1] ?? '';
  const rule = `OUTPUT -m owner --uid-owner ${uid}`;
  await shell(`iptables -I ${rule}`);
  return {
    sent: async () => {
      const line = (await shell('iptables -L OUTPUT -v -n -x'))
        .split('\n')
        .find((one) => one.includes(`owner UID match ${uid}`));
      return Number(line?.trim().split(/\s+/)[0]);
    },
    /** What a request of the app would do. */
    request: () => shell(`su ${uid} nc -w 1 maps.app.goo.gl 443 </dev/null; true`),
    stop: () => shell(`iptables -D ${rule}; umount /system/etc/hosts`),
  };
}

await airplane(true);
await open();
await instrument('Offer', {
  ...{ file: await put('lists.zip', LISTS), type: 'application/zip', share: '1' },
  ...{ text: 'Hikes', tap: 'Store 2 lists', then: 'Hikes, 1 place' },
});

test('one tap on a list in the share sheet stores the place, with the app ended before', async () => {
  await kill();
  try {
    await instrument('ShareText', {
      ...{ share: BAKERY, sheet: '1', taps: 'Hikes', then: 'Stored in \u{201c}Hikes\u{201d}\\.' },
    });
  } finally {
    await screenshot('shared');
  }
  assert.deepEqual(await shared(), [['Hikes', BAKERY]]);
});

test('the app itself takes the list used last, and the other list and undo work', async () => {
  await instrument('ShareText', {
    ...{ share: BAKERY, then: 'Already in \u{201c}Hikes\u{201d}\\.' },
  });
  await instrument('ShareText', {
    ...{ share: BLUFF, taps: 'Other list|Food', then: 'Stored in \u{201c}Food\u{201d}\\.' },
  });
  assert.deepEqual(await shared(), [
    ['Hikes', BAKERY],
    ['Food', BLUFF],
  ]);
  const third = textOf('Example Cave', 'ShareTest3');
  await instrument('ShareText', {
    ...{ share: third, taps: 'Undo', then: 'Taken out of \u{201c}Food\u{201d} again\\.' },
  });
  assert.equal((await shared()).length, 2);
});

test('a text without a link to Google Maps is refused', async () => {
  await instrument('ShareText', {
    ...{ share: 'Example Cave https://example.org/', then: '.*Nothing was stored\\.' },
  });
  assert.equal((await shared()).length, 2);
});

test('sharing makes no request', async () => {
  // Without the map, which asks for its tiles.
  await shell(`am force-stop ${APP}`);
  const requests = await countRequests();
  try {
    const share = textOf('Example Dam', 'ShareTest4');
    await instrument('ShareText', { share, then: 'Stored in \u{201c}Food\u{201d}\\.' });
    assert.notEqual(await appPid(), '');
    assert.equal(await requests.sent(), 0);
    await requests.request();
    assert.ok((await requests.sent()) > 0, 'the count misses a request');
  } finally {
    await requests.stop();
  }
});

test('the app shows the shared places, and that their position is not known', async () => {
  await open();
  await tap('Saved places');
  await tap('Hikes, 2 places');
  await see('Example Bakery');
  await see('Shared from Google Maps\\. Its position is not known yet\\.');
  await screenshot('shared-list');
});

test('no name or link of a shared place is in the log', async () => {
  const isLeak = (line: string) => /Example.(?:Bakery|Bluff|Cave|Dam)|ShareTest\d/i.test(line);
  assert.deepEqual(await positionsInLog(isLeak), []);
  await airplane(false);
  await shell(`am force-stop ${APP}`);
});
