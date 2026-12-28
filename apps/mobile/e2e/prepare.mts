/**
 * Leaves the device as recorder.e2e.mts does, for the test files that need the app with its
 * permissions and a database of the present schema: it can have run on another emulator (#203).
 */
import { APP, installed, open, query, see, shell, until } from './device.mts';

await installed();
for (const name of ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'POST_NOTIFICATIONS']) {
  await shell(`pm grant ${APP} android.permission.${name}`);
}
await open();
await see('Where am I');
await until('the database', () => query('SELECT id FROM recording'));
