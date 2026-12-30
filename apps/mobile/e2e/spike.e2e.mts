/**
 * Spike for #155, never to be merged: what an emulator can show of the alerts of the test build.
 * A computed walk due east at 1.5 m/s is fed as mock locations. The grid of the build has a line
 * 25 m east of the start and then every 50 m, and a crossing counts 5 m past a line, the accuracy
 * fed: so the alerts to expect follow from the distance walked.
 */
import geodesic from 'geographiclib-geodesic';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { adb, booted, query, screenshot, shell, until } from './device.mts';

const APP = 'io.github.theraccoonbear.mkfa.spike';
const MODULE = 'io.github.theraccoonbear.mkfa.recorder';
const TESTS = `${MODULE}.test`;
const root = join(import.meta.dirname, '../../..');
const apks = join(root, 'build/apk-test');
const DEVICE_TRACK = '/data/local/tmp/spike-track.csv';
const PORT = 8765;
const FILES = `/data/data/${APP}/files`;
const DATABASE = `/data/data/${APP}/no_backup/recordings.db`;
/** The log of the first spike build. */
const EARLIER = `${FILES}/spike-log.txt`;
/** How many fixes the earlier build is fed, so the walk of the present one starts there. */
const BEFORE = 100;

const start = Date.now();
const track = Array.from({ length: BEFORE + 600 }, (_, i) => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 90, i * 1.5);
  return [start + i * 1000, lat2, lon2, 5, '', '', 1.5, 0.25].join(',');
});

/** The alerts of a walk that started at fix BEFORE, when the track has been fed up to `fixes`. */
const expected = (fixes: number) => Math.floor((1.5 * (fixes - BEFORE - 1) - 30) / 50) + 1;

let fed = 0;
async function instrument(name: string, args: Record<string, string> = {}) {
  const extras = Object.entries(args).map(([key, value]) => `-e ${key} '${value}'`);
  const output = await shell(
    `am instrument -r -w ${extras.join(' ')} -e class ${MODULE}.${name} ` +
      `${TESTS}/androidx.test.runner.AndroidJUnitRunner`,
  );
  assert.match(output, /^OK \(/m, output);
  return output;
}

async function feed(to: number) {
  await instrument('Feed', { track: DEVICE_TRACK, from: String(fed), to: String(to) });
  fed = to;
}

/** `text` is a regular expression for the whole text of a view. */
const tap = (text: string) => instrument('Screen', { text, tap: '1' });
const look = async (text: string) => {
  const output = await instrument('Screen', { text, readable: '1' });
  const result = (key: string) =>
    new RegExp(`^INSTRUMENTATION_RESULT: ${key}=(.*)$`, 'm').exec(output)?.[1]?.trim() ?? '';
  const [left = 0, top = 0] = result('bounds').split(' ').map(Number);
  return { left, top, enabled: result('enabled'), selection: result('selection') };
};

const contents = (path: string) => shell(`cat ${path}`);
const walks = async () =>
  (await shell(`ls ${FILES}`)).split('\n').filter((name) => name.startsWith('walk-'));
/** The log of the newest walk of the present build. */
const log = async () => contents(`${FILES}/${(await walks()).at(-1)}`);
const alerts = async () => (await log()).split('\n').filter((line) => line.includes(' ALERT '));

const stored = async () => ({
  recordings: await query('SELECT * FROM recording', DATABASE),
  fixes: await query('SELECT * FROM fix', DATABASE),
});

const launch = (extras: string) => shell(`am start -W -n ${APP}/${MODULE}.SpikeActivity ${extras}`);

async function install() {
  await adb('install', '-r', join(apks, 'app.apk'));
}

const version = async () => /versionCode=(\d+)/.exec(await shell(`dumpsys package ${APP}`))?.[1];

async function stopWalk() {
  await tap('(?i)stop walk');
  await tap('(?i)stop the walk');
  await until('the stop', async () => (await log()).includes(' STOP '));
}

/** What Copy log and Share log hand over for the walk on show. */
async function handedOver() {
  await tap('(?i)copy log');
  await instrument('Clipboard');
  const copied = await contents(`/data/data/${TESTS}/files/clipboard.txt`);
  await shell(`rm -f /data/data/${TESTS}/files/received.gpx`);
  await tap('(?i)share log');
  // The end of the test would end the receiver with it.
  await instrument('Screen', { text: 'Receiver', tap: '1', stay: '5000' });
  const shared = await contents(`/data/data/${TESTS}/files/received.gpx`);
  return { copied, shared };
}

async function choose(label: string) {
  await tap('(?i)choose walk');
  await tap(label);
}

/** What the device itself says about the state that a phase asked for. */
async function deviceState() {
  const read = async (command: string) => (await shell(command)).replaceAll('\n', ' ');
  return [
    `screen ${await read("dumpsys power | grep -m1 'mWakefulness=' || true")}`,
    `deep ${await read('dumpsys deviceidle get deep')}`,
    `light ${await read('dumpsys deviceidle get light')}`,
  ].join(', ');
}

/** Walks on to a fix and writes down what happened; only `required` phases have to alert. */
async function phase(name: string, to: number, required: boolean) {
  const before = (await alerts()).length;
  const state = await deviceState();
  await feed(to);
  const after = (await alerts()).length;
  console.log(
    `PHASE ${name}: ${after - before} alerts, ${after} in all, ${expected(to)} expected in all | ${state}`,
  );
  if (required) assert.equal(after, expected(to), name);
}

test('the test build alerts from the recorder service', async () => {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.end('x'.repeat(20_000));
  });
  await new Promise<void>((done) => server.listen(PORT, done));
  try {
    const badging = await promisify(execFile)(
      join(process.env['ANDROID_HOME'] ?? '', 'build-tools/37.0.0/aapt2'),
      ['dump', 'badging', join(apks, 'app.apk')],
    );
    console.log(
      badging.stdout.match(/^(package|targetSdkVersion|uses-permission).*$/gm)?.join('\n'),
    );
    const manifest = await promisify(execFile)(
      join(process.env['ANDROID_HOME'] ?? '', 'build-tools/37.0.0/aapt2'),
      ['dump', 'xmltree', '--file', 'AndroidManifest.xml', join(apks, 'app.apk')],
    );
    const authorities = [...manifest.stdout.matchAll(/authorities\([^)]*\)="([^"]+)"/g)].map(
      (match) => match[1] ?? '',
    );
    console.log(`authorities: ${authorities.join(' ')}`);
    assert.match(badging.stdout, new RegExp(`^package: name='${APP}'`, 'm'));
    assert.ok(authorities.length > 0);
    // Nothing that would clash with the app itself when both are installed.
    assert.deepEqual(
      authorities.filter((authority) => !authority.startsWith(`${APP}.`)),
      [],
    );

    await booted();
    // The first build of the spike, as it is on the phone (scripts/spike-previous.sh).
    await adb('install', '-r', join(root, 'build/previous/app.apk'));
    await adb('install', '-r', '-t', join(apks, 'recorder-test.apk'));
    await shell(`appops set ${TESTS} android:mock_location allow`);
    for (const permission of [
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'POST_NOTIFICATIONS',
    ])
      await shell(`pm grant ${APP} android.permission.${permission}`);
    const file = join(root, 'build/emulator/spike-track.csv');
    await writeFile(file, track.join('\n'));
    await adb('push', file, DEVICE_TRACK);
    await shell(`chmod 644 ${DEVICE_TRACK}`);
    // Before the service listens, or the emulator's own positions would come through.
    await feed(0);
    const walking = `--ez autostart true --es url http://10.0.2.2:${PORT}/load --ei every 30`;
    await launch(walking);
    await until('the earlier build', async () =>
      (await contents(EARLIER)).includes('SERVICE listening'),
    );
    await feed(BEFORE);
    await tap('(?i)stop walk');
    await until('its stop', async () => (await contents(EARLIER)).includes(' STOP '));
    const earlier = await contents(EARLIER);
    const recorded = await stored();
    const earlierVersion = await version();
    assert.ok(earlier.includes(' ALERT '));
    assert.equal(recorded.recordings.length, 1);
    assert.ok(recorded.fixes.length > 0);

    // The update: the same id and key, or Android would refuse it.
    await install();
    assert.ok(Number(await version()) >= Number(earlierVersion));
    assert.equal(await contents(EARLIER), earlier);
    assert.deepEqual(await stored(), recorded);
    console.log(
      `UPDATE kept ${earlier.split('\n').length} log lines and ${recorded.fixes.length} fixes, ` +
        `version code ${earlierVersion} then ${await version()}`,
    );

    await launch(walking);
    await until('the service', async () => (await log()).includes('SERVICE listening'));
    assert.equal(await contents(EARLIER), earlier);
    assert.equal((await look('(?i)start walk')).enabled, 'false');

    await phase('screen on', BEFORE + 80, true);

    // A selection stays while the log grows.
    const text = '(?s)WALK RUNNING.*';
    const { left, top } = await look(text);
    await shell(`input swipe ${left + 80} ${top + 30} ${left + 80} ${top + 30} 1200`);
    const { selection } = await look(text);
    const [from = -1, to = -1] = selection.split(' ').map(Number);
    assert.ok(from >= 0 && to > from, `no selection: ${selection}`);
    await phase('screen on, with a selection', BEFORE + 130, true);
    assert.equal((await look(text)).selection, selection);
    console.log(`SELECTION ${selection} kept while the log grew`);
    await shell('input keyevent BACK');

    await shell('dumpsys battery unplug');
    await shell('input keyevent SLEEP');
    await phase('screen off', BEFORE + 160, true);

    await shell('dumpsys deviceidle enable');
    await shell('dumpsys deviceidle force-idle light');
    await phase('forced light doze', BEFORE + 240, false);

    await shell('dumpsys deviceidle force-idle deep');
    await phase('forced deep doze', BEFORE + 320, false);
    await shell('dumpsys deviceidle unforce');

    await shell('cmd power set-mode 1');
    await shell('input keyevent SLEEP');
    await phase('battery saver, screen off', BEFORE + 400, false);
    await shell('cmd power set-mode 0');

    await shell('cmd notification set_dnd priority');
    await phase('do not disturb (priority), screen off', BEFORE + 480, false);
    await shell('cmd notification set_dnd off');

    // The system restarts the service after its process was killed (ADR-1005).
    await shell(`kill -9 $(pidof ${APP})`);
    let restarted = true;
    await until(
      'the restart',
      async () => (await log()).split('SERVICE listening').length > 2,
      90,
    ).catch(() => (restarted = false));
    console.log(`restarted after a kill: ${restarted}`);
    if (restarted) await phase('after a kill, screen off', BEFORE + 600, false);
    await sleep(2000);

    const numbers = (await alerts()).map((line) => Number(/ ALERT (\d+) /.exec(line)?.[1]));
    // The count goes on over the restart.
    assert.deepEqual(
      numbers,
      numbers.map((_, i) => i + 1),
    );
    console.log(await log());

    // Stopping asks first.
    await shell('dumpsys battery reset');
    await shell('input keyevent WAKEUP');
    await shell('wm dismiss-keyguard');
    await launch('');
    await tap('(?i)stop walk');
    await tap('(?i)keep walking');
    assert.ok(!(await log()).includes(' STOP '));
    await stopWalk();
    const second = await log();

    // Start only begins another log. Started anew, so that the button gets the local address.
    await shell(`am force-stop ${APP}`);
    await launch(`--es url http://10.0.2.2:${PORT}/load --ei every 30`);
    await tap('(?i)start walk');
    await until('the third walk', async () => (await walks()).length === 2);
    await stopWalk();
    assert.equal(await contents(EARLIER), earlier);
    assert.equal(await contents(`${FILES}/${(await walks())[0]}`), second);
    console.log('START left both earlier logs as they were');

    // The whole of a chosen walk, also of a long one.
    const long = Array.from(
      { length: 1500 },
      (_, i) => `12:00:00.000 ALIVE line ${i} of a long walk ${'.'.repeat(110)}`,
    ).join('\n');
    const longFile = join(root, 'build/emulator/long.txt');
    await writeFile(longFile, `${long}\n`);
    await adb('push', longFile, `${FILES}/walk-19990101-000000.txt`);
    await shell(`chmod 666 ${FILES}/walk-19990101-000000.txt && restorecon -R ${FILES}`);
    for (const [label, walk] of [
      ['Walk of the earlier build', earlier],
      ['1999-01-01 00:00:00', long],
    ] as const) {
      await choose(label);
      const { copied, shared } = await handedOver();
      assert.equal(copied, shared, label);
      assert.ok(shared.startsWith(`Spike walk ${label}`), shared.slice(0, 100));
      assert.match(shared, /Position to sound/);
      assert.ok(shared.endsWith(walk.trim()), `${label}: not the whole log`);
      console.log(`HANDED OVER ${label}: ${shared.length} characters, copied and shared alike`);
    }
    console.log(
      `requests seen by the server: ${requests.length}, ${[...new Set(requests)].join()}`,
    );
    await sleep(2000);
    await screenshot('spike');
  } finally {
    await log().then(
      (text) => writeFile(join(root, 'build/emulator/spike.log'), text),
      () => undefined,
    );
    server.close();
  }
});
