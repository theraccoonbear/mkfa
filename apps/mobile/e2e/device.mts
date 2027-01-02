import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { Week } from './dated-stand-in.mts';
import { hasPosition } from './log.mts';
import { HOST, land, TERRAIN_HOST } from './stand-in.mts';

const run = promisify(execFile);
export const APP = 'io.github.theraccoonbear.mkfa';
const TESTS = `${APP}.recorder.test`;
const DIRECTORY = `/data/data/${APP}/no_backup`;
export const DATABASE = `${DIRECTORY}/recordings.db`;
export const EVENTS = `${DIRECTORY}/events.db`;
export const PLACES = `${DIRECTORY}/places.db`;
const COPY = '/data/local/tmp/recordings-copy';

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
  // Asked again: right after a boot the connection can be closed or the device offline.
  await until('root', async () => {
    if ((await shell('id -u')) === '0') return true;
    await adb('root');
    return false;
  });
  // A slow machine makes the system itself miss its deadlines; the dialog would cover the app.
  await shell('settings put global hide_error_dialogs 1');
  await shell('wm dismiss-keyguard');
}

/** Installs the app and the tools that the tests use beside it. */
export async function installed(): Promise<void> {
  await booted();
  const apks = join(import.meta.dirname, '../../../build/apk-test');
  await adb('install', '-r', join(apks, 'app.apk'));
  await adb('install', '-r', '-t', join(apks, 'recorder-test.apk'));
  await shell(`appops set ${TESTS} android:mock_location allow`);
  await adb('logcat', '-G', '16M');
}

/** Leaves a file on the device. */
export async function put(
  name: string,
  content: string | Uint8Array,
  directory = '/data/local/tmp',
) {
  const file = join(import.meta.dirname, '../../../build/emulator', name);
  await writeFile(file, content);
  await adb('push', file, `${directory}/${name}`);
  await shell(`chmod 644 ${directory}/${name}`);
  return `${directory}/${name}`;
}

/** Runs one of the classes of the recorder's instrumented tests. */
export async function instrument(name: string, args: Record<string, string> = {}): Promise<string> {
  const extras = Object.entries(args).map(([key, value]) => `-e ${key} '${value}'`);
  const output = await shell(
    `am instrument -r -w ${extras.join(' ')} -e class ${APP}.recorder.${name} ${TESTS}/androidx.test.runner.AndroidJUnitRunner`,
  );
  if (!/^OK \(/m.test(output)) throw new Error(`${name} failed:\n${output}`);
  return output;
}

/** `text` is a regular expression for the whole text. */
export const see = (text: string) => instrument('Screen', { text });
/** As `see`, but the text also has to have a size and be in view. */
export const read = (text: string) => instrument('Screen', { text, readable: '1' });
/** Where a text that can be read is on the screen, in pixels. */
export async function bounds(text: string) {
  const edges = /bounds=(\d+) (\d+) (\d+) (\d+)/
    .exec(await read(text))
    ?.slice(1)
    .map(Number);
  if (!edges) throw new Error(`no bounds of ${text}`);
  const [left = 0, top = 0, right = 0, bottom = 0] = edges;
  return { left, top, right, bottom };
}
export const tap = (text: string) => instrument('Screen', { text, tap: '1' });

export const back = () => shell('input keyevent BACK');

export const open = () => shell(`am start -W -n ${APP}/.MainActivity`);

/** Leaves a picture of the screen in build/emulator. */
export async function screenshot(name: string): Promise<void> {
  const { stdout } = await run('adb', ['exec-out', 'screencap', '-p'], {
    encoding: 'buffer',
    maxBuffer: 1 << 28,
  });
  await writeFile(join(import.meta.dirname, `../../../build/emulator/${name}.png`), stdout);
}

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

/** How many pixels in a rectangle of the screen have a colour. */
export async function coloured(
  rectangle: readonly [number, number, number, number],
  wanted: readonly number[],
): Promise<number> {
  let found = 0;
  await pixels(rectangle, (_x, _y, colour) => {
    if (near(colour, wanted)) found++;
  });
  return found;
}

/** How many pixels of the map above a panel have each of the colours. */
export async function painted(
  bottom: number,
  colours: readonly (readonly number[])[],
): Promise<number[]> {
  const found = colours.map(() => 0);
  await pixels([0, 180, 720, bottom], (_x, _y, colour) =>
    colours.forEach((wanted, i) => {
      if (near(colour, wanted)) found[i] = (found[i] ?? 0) + 1;
    }),
  );
  return found;
}

/** The longest unbroken stretch of a colour in any column of a rectangle of the screen, in pixels. */
export async function longestDown(
  rectangle: readonly [number, number, number, number],
  wanted: readonly number[],
): Promise<number> {
  let longest = 0;
  const running = new Map<number, number>();
  await pixels(rectangle, (x, _y, colour) => {
    const length = near(colour, wanted) ? (running.get(x) ?? 0) + 1 : 0;
    running.set(x, length);
    longest = Math.max(longest, length);
  });
  return longest;
}

/** Waits until the outline of a parcel is on the map, above the row `bottom` of the screen. */
export async function outlined(what: string, bottom: number): Promise<void> {
  try {
    await until(what, async () => {
      let dark = 0;
      await pixels([0, 180, 720, bottom], (_x, _y, colour) => {
        if (near(colour, [0x21, 0x25, 0x29])) dark++;
      });
      return dark > 1000;
    });
  } finally {
    await screenshot(what.replaceAll(' ', '-'));
  }
}

/** The part of the map that neither the numbers nor the buttons cover. */
const MAP = [0, 180, 720, 800] as const;

/**
 * The box around the route on the map, how many pixels at it have the colour of the symbol of a
 * start, and the share that the stand-in's tiles cover.
 */
export async function map() {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const raspberry: (readonly [number, number])[] = [];
  let tiles = 0;
  await pixels(MAP, (x, y, colour) => {
    if (near(colour, land)) tiles++;
    if (near(colour, [0xa6, 0x1e, 0x4d])) raspberry.push([x, y]);
    if (!near(colour, [0xd6, 0x33, 0x6c])) return;
    box.left = Math.min(box.left, x);
    box.top = Math.min(box.top, y);
    box.right = Math.max(box.right, x);
    box.bottom = Math.max(box.bottom, y);
  });
  // A button on the map has this colour too.
  const start = raspberry.filter(
    ([x, y]) => x > box.left - 40 && x < box.right + 40 && y > box.top - 40 && y < box.bottom + 40,
  ).length;
  return { box, start, tiles: tiles / ((MAP[2] - MAP[0]) * (MAP[3] - MAP[1])) };
}

/**
 * Waits for a route line that is longer than a symbol on it, on tiles or on
 * none, and returns its box. The symbol of the start has to be there too: with a
 * new style it can come later than the line, and covers its beginning (ADR-1139).
 */
export async function drawn(what: string, tiles: boolean | 'any' = false, seconds = 60) {
  try {
    return await until(
      what,
      async () => {
        const { box, start, tiles: share } = await map();
        const length = Math.max(box.right - box.left, box.bottom - box.top);
        return length > 60 && start > 200 && (tiles === 'any' || share > 0.5 === tiles) && box;
      },
      seconds,
    );
  } finally {
    await screenshot(what.replaceAll(' ', '-'));
  }
}

export const airplane = (on: boolean) =>
  shell(`cmd connectivity airplane-mode ${on ? 'enable' : 'disable'}`);

/**
 * Makes the device look for the tile server at its own port 443, until the next boot.
 * Only apps that start afterwards trust it. Resolves with a function that starts
 * the stand-in, with a map to be kept if a week is given, and resolves with one that stops it.
 */
export async function standIn(directory: string): Promise<(week?: Week) => Promise<() => void>> {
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
  const names = [HOST, TERRAIN_HOST, 'services.arcgis.com', 'services3.arcgis.com'];
  await writeFile(hosts, `127.0.0.1 localhost ${names.join(' ')}\n`);
  const work = '/data/local/tmp/tiles';
  // What an earlier call has put there would point to files that are gone.
  await shell(`umount /system/etc/hosts; for pid in $(pidof zygote64 zygote); do nsenter \
    --mount=/proc/$pid/ns/mnt -- umount /apex/com.android.conscrypt/cacerts; done; true`);
  await shell(`rm -rf ${work}; mkdir -p ${work}`);
  await shell(`cp -r /apex/com.android.conscrypt/cacerts ${work}/cacerts`);
  await adb('push', hosts, `${work}/hosts`);
  await adb('push', authority, `${work}/cacerts/${stdout.trim()}.0`);
  await shell(`chmod -R a+rX ${work}; chcon -R u:object_r:system_file:s0 ${work}`);
  await shell(`mount --bind ${work}/hosts /system/etc/hosts`);
  // Apps get the file system that the zygote sees.
  await shell(`for pid in $(pidof zygote64 zygote); do nsenter --mount=/proc/$pid/ns/mnt -- \
    mount --bind ${work}/cacerts /apex/com.android.conscrypt/cacerts; done`);
  return (week) => serveTiles(directory, week);
}

/** What the stand-in has been asked, a line each. */
export const asked: string[] = [];

async function serveTiles(directory: string, week?: Week): Promise<() => void> {
  // Over adb, because the emulator's Wi-Fi does not come back after airplane mode.
  await adb('reverse', 'tcp:443', 'tcp:443');
  const server = spawn(
    process.execPath,
    [
      join(import.meta.dirname, 'tile-server.mts'),
      directory,
      ...(week ? [JSON.stringify(week)] : []),
    ],
    {
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  await new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (text) => {
      process.stdout.write(`tile server: ${text}`);
      asked.push(...String(text).split('\n'));
      resolve();
    });
    server.on('exit', () => reject(new Error('the tile server does not start')));
  });
  return () => void server.kill();
}

/** Lines of the log with a position of the walks, or with what else is looked for. */
export async function positionsInLog(isLeak = hasPosition): Promise<string[]> {
  const log = await adb('logcat', '-d', '-b', 'main,system,crash,events');
  if (!log.includes(APP)) throw new Error('the log does not cover the app');
  return log.split('\n').filter((line) => isLeak(line));
}

export const notifications = () => shell('dumpsys notification --noredact');

export const appPid = () => shell(`pidof ${APP} || true`);

/**
 * Ends the app's process as a crash would, and waits until Android has removed
 * its screen: an app that is opened before that goes to the screen that is
 * about to be removed, and then is gone.
 */
export async function kill(): Promise<void> {
  await shell(`kill -9 ${await appPid()}`);
  await until(
    'Android to notice that the app has died',
    async () => !(await shell('dumpsys activity activities')).includes(`${APP}/.MainActivity`),
  );
}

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

/** Gives the app another database, as if it had been there before an update. */
export async function replaceDatabase(file: string): Promise<void> {
  await shell(`am force-stop ${APP}`);
  await shell(`rm -f ${DATABASE} ${DATABASE}-wal ${DATABASE}-shm ${DATABASE}-journal ${EVENTS}*`);
  await adb('push', file, DATABASE);
  await shell(`chown $(stat -c %u:%g /data/data/${APP}) ${DATABASE}`);
  await shell(`chmod 660 ${DATABASE}`);
  await shell(`restorecon ${DATABASE}`);
}

/**
 * Copies a database of the app and its write-ahead log on the device. The app is
 * paused meanwhile: a checkpoint between the two copies would leave a database
 * and a log that do not belong together. One command on the device, so that the
 * app goes on also when the connection breaks. Done again when the app has
 * started or ended meanwhile, because a new process is not paused.
 */
const copyDatabase = (database: string) =>
  shell(`trap '[ -z "$pid" ] || kill -CONT $pid 2>/dev/null' EXIT
    while
      rm -rf ${COPY}
      mkdir ${COPY} || exit 1
      pid=$(pidof ${APP})
      [ -z "$pid" ] || kill -STOP $pid
      cp ${database} ${COPY}/copy.db || exit 1
      # Without a log everything is in the database file.
      [ ! -e ${database}-wal ] || cp ${database}-wal ${COPY}/copy.db-wal || exit 1
      [ -z "$pid" ] || kill -CONT $pid
      [ "$(pidof ${APP})" != "$pid" ]
    do :; done`);

/** Reads a copy of a database of the app, with its write-ahead log. */
export async function query<T>(sql: string, file = DATABASE): Promise<T[]> {
  const directory = await mkdtemp(join(tmpdir(), 'recordings-'));
  try {
    await copyDatabase(file);
    await adb('pull', `${COPY}/.`, directory);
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

export interface StoredEvent {
  readonly id: number;
  /** Counted from 0 in its recording, as in `storedFixes`. */
  readonly segment: number;
  readonly time: number;
  readonly kind: string;
  readonly value: Readonly<Record<string, unknown>>;
}

/** The events of the newest recording (ADR-1159). */
export async function storedEvents(): Promise<StoredEvent[]> {
  const segments = await query<{ id: number; recording: number }>(
    `SELECT id, recording_id AS recording FROM segment
      WHERE recording_id = (SELECT max(id) FROM recording) ORDER BY id`,
  );
  const rows = await query<Omit<StoredEvent, 'value'> & { value: string }>(
    `SELECT id, segment_id AS segment, time, kind, value FROM event
      WHERE recording_id = ${segments[0]?.recording ?? 0} ORDER BY id`,
    EVENTS,
  );
  return rows.map((row) => ({
    ...row,
    segment: segments.findIndex(({ id }) => id === row.segment),
    value: JSON.parse(row.value) as StoredEvent['value'],
  }));
}

/** Waits until the device finds the stand-in, by name. */
export const reachTiles = () =>
  until(
    'a connection to the tile server',
    async () => (await shell(`echo | nc -w 2 ${HOST} 443 >/dev/null && echo open`)) === 'open',
    120,
  );
