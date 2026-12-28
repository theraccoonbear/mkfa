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
import { adb, booted, screenshot, shell, until } from './device.mts';

const APP = 'io.github.theraccoonbear.mkfa.spike';
const MODULE = 'io.github.theraccoonbear.mkfa.recorder';
const TESTS = `${MODULE}.test`;
const root = join(import.meta.dirname, '../../..');
const apks = join(root, 'build/apk-test');
const DEVICE_TRACK = '/data/local/tmp/spike-track.csv';
const PORT = 8765;

const start = Date.now();
const track = Array.from({ length: 600 }, (_, i) => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 90, i * 1.5);
  return [start + i * 1000, lat2, lon2, 5, '', '', 1.5, 0.25].join(',');
});

const expected = (fixes: number) => Math.floor((1.5 * (fixes - 1) - 30) / 50) + 1;

let fed = 0;
async function feed(to: number) {
  const output = await shell(
    `am instrument -r -w -e track ${DEVICE_TRACK} -e from ${fed} -e to ${to} ` +
      `-e class ${MODULE}.Feed ${TESTS}/androidx.test.runner.AndroidJUnitRunner`,
  );
  assert.match(output, /^OK \(/m, output);
  fed = to;
}

const log = () => shell(`cat /data/data/${APP}/files/spike-log.txt`);
const alerts = async () => (await log()).split('\n').filter((line) => line.includes(' ALERT '));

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
    await adb('install', '-r', join(apks, 'app.apk'));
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
    await shell(
      `am start -W -n ${APP}/${MODULE}.SpikeActivity --ez autostart true ` +
        `--es url http://10.0.2.2:${PORT}/load --ei every 30`,
    );
    await until('the service', async () => (await log()).includes('SERVICE listening'));

    await phase('screen on', 80, true);

    await shell('dumpsys battery unplug');
    await shell('input keyevent SLEEP');
    await phase('screen off', 160, true);

    await shell('dumpsys deviceidle enable');
    await shell('dumpsys deviceidle force-idle light');
    await phase('forced light doze', 240, false);

    await shell('dumpsys deviceidle force-idle deep');
    await phase('forced deep doze', 320, false);
    await shell('dumpsys deviceidle unforce');

    await shell('cmd power set-mode 1');
    await shell('input keyevent SLEEP');
    await phase('battery saver, screen off', 400, false);
    await shell('cmd power set-mode 0');

    await shell('cmd notification set_dnd priority');
    await phase('do not disturb (priority), screen off', 480, false);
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
    if (restarted) await phase('after a kill, screen off', 600, false);
    await sleep(2000);

    const numbers = (await alerts()).map((line) => Number(/ ALERT (\d+) /.exec(line)?.[1]));
    // The count goes on over the restart.
    assert.deepEqual(
      numbers,
      numbers.map((_, i) => i + 1),
    );
    console.log(await log());
    console.log(
      `requests seen by the server: ${requests.length}, ${[...new Set(requests)].join()}`,
    );
    await shell('dumpsys battery reset');
    await shell('input keyevent WAKEUP');
    await shell('wm dismiss-keyguard');
    await shell(`am start -W -n ${APP}/${MODULE}.SpikeActivity`);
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
