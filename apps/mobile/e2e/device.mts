import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { HOST, land } from './stand-in.mts';

const run = promisify(execFile);
export const APP = 'io.github.theraccoonbear.mkfa';
const WORK = join(import.meta.dirname, '../../../build/emulator');
const TESTS = `${APP}.recorder.test`;
const DATABASE = `/data/data/${APP}/no_backup/recordings.db`;

export async function adb(...args: string[]): Promise<string> {
  const { stdout } = await run('adb', args, { maxBuffer: 1 << 28, timeout: 600_000 });
  return stdout;
}

export async function shell(command: string): Promise<string> {
  return (await adb('shell', command)).trim();
}

/** Repeats a check until it gives something. */
export async function until<T>(
  what: string,
  check: () => Promise<T | undefined | false>,
  seconds = 60,
): Promise<T> {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const result = await check().catch(() => undefined);
    if (result !== undefined && result !== false) return result;
    if (Date.now() > end) throw new Error(`gave up waiting: ${what}`);
    await sleep(500);
  }
}

export async function booted(): Promise<void> {
  await adb('wait-for-device');
  await until(
    'the device to boot',
    async () => (await shell('getprop sys.boot_completed')) === '1',
    300,
  );
  // The device drops connections for a while after it has booted.
  await until('root', async () => {
    await adb('root');
    await adb('wait-for-device');
    return (await shell('id -u')) === '0';
  });
  // A slow machine makes the system itself miss its deadlines; the dialog would cover the app.
  await shell('settings put global hide_error_dialogs 1');
  await shell('wm dismiss-keyguard');
}

/** Runs one of the classes of the recorder's instrumented tests. */
export async function instrument(name: string, args: Record<string, string> = {}): Promise<void> {
  const extras = Object.entries(args).map(([key, value]) => `-e ${key} '${value}'`);
  const output = await shell(
    `am instrument -w ${extras.join(' ')} -e class ${APP}.recorder.${name} ${TESTS}/androidx.test.runner.AndroidJUnitRunner`,
  );
  if (!/^OK \(/m.test(output)) throw new Error(`${name} failed:\n${output}`);
}

/** `text` is a regular expression for the whole text. */
export const see = (text: string) => instrument('Screen', { text });
export const tap = (text: string) => instrument('Screen', { text, tap: '1' });

export const open = () => shell(`am start -W -n ${APP}/.MainActivity`);

/** Calls `visit` for the pixels in a rectangle of the screen, with their red, green and blue. */
async function pixels(
  [left, top, right, bottom]: readonly [number, number, number, number],
  visit: (x: number, y: number, colour: readonly [number, number, number]) => void,
) {
  const { stdout } = await run('adb', ['exec-out', 'screencap'], {
    encoding: 'buffer',
    maxBuffer: 1 << 28,
  });
  // Width, height, format and colour space, then four bytes a pixel.
  const width = stdout.readUInt32LE(0);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const at = 16 + 4 * (y * width + x);
      visit(x, y, [stdout.readUInt8(at), stdout.readUInt8(at + 1), stdout.readUInt8(at + 2)]);
    }
  }
}

const near = (a: readonly number[], b: readonly number[]) =>
  a.every((value, i) => Math.abs(value - (b[i] ?? 0)) < 8);

/** The share of white pixels in a rectangle of the screen. */
export async function whiteness(left: number, top: number, right: number, bottom: number) {
  let white = 0;
  await pixels([left, top, right, bottom], (_x, _y, colour) => {
    if (colour.every((value) => value === 0xff)) white++;
  });
  return white / ((right - left) * (bottom - top));
}

/** The part of the map that neither the numbers nor the buttons cover. */
const MAP = [0, 180, 720, 800] as const;

/** The box around the route on the map, and the share that the stand-in's tiles cover. */
export async function map() {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  let tiles = 0;
  await pixels(MAP, (x, y, colour) => {
    if (near(colour, land)) tiles++;
    if (!near(colour, [0xd6, 0x33, 0x6c])) return;
    box.left = Math.min(box.left, x);
    box.top = Math.min(box.top, y);
    box.right = Math.max(box.right, x);
    box.bottom = Math.max(box.bottom, y);
  });
  return { box, tiles: tiles / ((MAP[2] - MAP[0]) * (MAP[3] - MAP[1])) };
}

/** Waits for a route line that is longer than the dot at its end, and returns its box. */
export async function drawn(what: string, tiles = false, seconds = 60) {
  try {
    return await until(
      what,
      async () => {
        const { box, tiles: share } = await map();
        const length = Math.max(box.right - box.left, box.bottom - box.top);
        return length > 60 && share > 0.5 === tiles && box;
      },
      seconds,
    );
  } finally {
    // CI keeps it.
    const name = `${what.replaceAll(' ', '-')}.png`;
    await shell('screencap -p /data/local/tmp/screen.png');
    await adb('pull', '/data/local/tmp/screen.png', join(WORK, name));
  }
}

export const airplane = (on: boolean) =>
  shell(`cmd connectivity airplane-mode ${on ? 'enable' : 'disable'}`);

/**
 * Makes the device look for the tile server at its own port 443, until the next boot.
 * Only apps that start afterwards trust it. Resolves with a function that starts
 * the stand-in and resolves with one that stops it.
 */
export async function standIn(directory: string): Promise<() => Promise<() => void>> {
  await run(join(import.meta.dirname, 'tile-certificate.sh'), [directory]);
  const authority = join(directory, 'ca.pem');
  const { stdout } = await run('openssl', [
    'x509',
    '-in',
    authority,
    '-noout',
    '-subject_hash_old',
  ]);
  const hosts = join(directory, 'hosts');
  await writeFile(hosts, `127.0.0.1 localhost ${HOST}\n`);
  const work = '/data/local/tmp/tiles';
  await shell(`rm -rf ${work}; mkdir -p ${work}`);
  await shell(`cp -r /apex/com.android.conscrypt/cacerts ${work}/cacerts`);
  await adb('push', hosts, `${work}/hosts`);
  await adb('push', authority, `${work}/cacerts/${stdout.trim()}.0`);
  await shell(`chmod -R a+rX ${work}; chcon -R u:object_r:system_file:s0 ${work}`);
  await shell(`mount --bind ${work}/hosts /system/etc/hosts`);
  // Apps get the file system that the zygote sees.
  await shell(`for pid in $(pidof zygote64 zygote); do nsenter --mount=/proc/$pid/ns/mnt -- \
    mount --bind ${work}/cacerts /apex/com.android.conscrypt/cacerts; done`);
  return () => serveTiles(directory);
}

async function serveTiles(directory: string): Promise<() => void> {
  // Over adb, because the emulator's Wi-Fi does not come back after airplane mode.
  await adb('reverse', 'tcp:443', 'tcp:443');
  const server = spawn(
    process.execPath,
    [join(import.meta.dirname, 'tile-server.mts'), directory],
    {
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  await new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (text) => {
      process.stdout.write(`tile server: ${text}`);
      resolve();
    });
    server.on('exit', () => reject(new Error('the tile server does not start')));
  });
  return () => void server.kill();
}

export const notifications = () => shell('dumpsys notification --noredact');

export const appPid = () => shell(`pidof ${APP} || true`);

export interface Row {
  readonly segment: number;
  readonly time: number;
  readonly lat: number;
  readonly lon: number;
  readonly accuracy: number | null;
  readonly altitude: number | null;
  readonly altitude_accuracy: number | null;
  readonly speed: number | null;
  readonly speed_accuracy: number | null;
}

/** Reads a copy of the app's database, with its write-ahead log. */
export async function query<T>(sql: string): Promise<T[]> {
  const directory = await mkdtemp(join(tmpdir(), 'recordings-'));
  try {
    for (const suffix of ['', '-wal']) {
      await adb('pull', DATABASE + suffix, join(directory, `copy.db${suffix}`)).catch((error) => {
        // Without a log everything is in the database file.
        if (suffix === '') throw error;
      });
    }
    const database = new DatabaseSync(join(directory, 'copy.db'));
    try {
      return database.prepare(sql).all() as T[];
    } finally {
      database.close();
    }
  } finally {
    await rm(directory, { recursive: true });
  }
}

/** The fixes of the newest recording, with its segments numbered from 0. */
export const storedFixes = () =>
  query<Row>(`SELECT (SELECT count(*) FROM segment s
      WHERE s.recording_id = segment.recording_id AND s.id < segment.id) AS segment,
    time, lat, lon, accuracy, altitude, altitude_accuracy, speed, speed_accuracy
    FROM fix JOIN segment ON segment.id = segment_id
    WHERE recording_id = (SELECT max(id) FROM recording) ORDER BY fix.id`);

/** Waits until the device finds the stand-in, by name. */
export const reachTiles = () =>
  until(
    'a connection to the tile server',
    async () => (await shell(`echo | nc -w 2 ${HOST} 443 >/dev/null && echo open`)) === 'open',
    120,
  );
