/**
 * Uninstalling the app by hand. Runs last, because it ends with the app installed
 * anew, and after gpx.e2e.mts, whose recordings it looks for.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { adb, APP, open, query, screenshot, see, shell, tap, until } from './device.mts';

const counts = async () =>
  (
    await query<{ recordings: number; fixes: number }>(
      'SELECT (SELECT count(*) FROM recording) AS recordings, (SELECT count(*) FROM fix) AS fixes',
    )
  ).map((row) => ({ ...row }))[0];

test('Android offers to keep the recordings, and the app installed again has them', async () => {
  const before = await counts();
  assert(before && before.fixes > 0);
  // Android ignores the request when it comes from root.
  await shell(`su 2000 am start -W -a android.intent.action.DELETE -d package:${APP}`);
  try {
    await see('Keep .* of app data\\.?');
  } finally {
    await screenshot('uninstall');
  }
  await tap('Keep .* of app data\\.?');
  await screenshot('uninstall-keep');
  await tap('OK|Uninstall');
  await until('the app to be gone', async () => (await shell(`pm path ${APP} || true`)) === '');
  await adb('install', join(import.meta.dirname, '../../../build/apk-test/app.apk'));
  await open();
  assert.deepEqual(await counts(), before);
});
