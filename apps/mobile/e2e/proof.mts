/** Temporary, for #182: what the map shows from one picture to the next. */
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';

const run = promisify(execFile);
const near = (at: number, data: Buffer, wanted: readonly number[]) =>
  wanted.every((value, i) => Math.abs(data.readUInt8(at + i) - value) < 8);

function png(data: Buffer, width: number, height: number): Buffer {
  const rows = Buffer.alloc(height * (1 + 4 * width));
  for (let y = 0; y < height; y++) {
    data.copy(rows, y * (1 + 4 * width) + 1, 16 + 4 * width * y, 16 + 4 * width * (y + 1));
  }
  const chunk = (type: string, body: Buffer) => {
    const typed = Buffer.concat([Buffer.from(type), body]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(body.length);
    sum.writeUInt32BE(crc32(typed));
    return Buffer.concat([length, typed, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Without a pause, until line, start and tiles have been there for 3 s. */
export async function watch(): Promise<void> {
  const end = Date.now() + 150_000;
  let settled = 0;
  let last = '';
  let pictures = 0;
  while (Date.now() < end && (settled === 0 || Date.now() - settled < 3000)) {
    const { stdout } = await run('adb', ['exec-out', 'screencap'], {
      encoding: 'buffer',
      maxBuffer: 1 << 28,
    });
    const now = Date.now();
    const [width, height] = [stdout.readUInt32LE(0), stdout.readUInt32LE(4)];
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let [start, tiles] = [0, 0];
    for (let y = 180; y < 800; y++) {
      for (let x = 0; x < width; x++) {
        const at = 16 + 4 * (y * width + x);
        if (near(at, stdout, [0x00, 0xa0, 0x50])) tiles++;
        if (near(at, stdout, [0xa6, 0x1e, 0x4d])) start++;
        if (!near(at, stdout, [0xd6, 0x33, 0x6c])) continue;
        box[0] = Math.min(box[0] ?? 0, x);
        box[1] = Math.min(box[1] ?? 0, y);
        box[2] = Math.max(box[2] ?? 0, x);
        box[3] = Math.max(box[3] ?? 0, y);
      }
    }
    const share = (tiles / (width * 620)).toFixed(2);
    const state = `box ${box.join(' ')}, start ${start}, tiles ${share}`;
    if (state !== last) {
      console.log(`proof ${new Date(now).toISOString()} ${state}`);
      if (pictures < 40) {
        const name = `proof-${String(pictures++).padStart(2, '0')}.png`;
        await writeFile(
          join(import.meta.dirname, '../../../build/emulator', name),
          png(stdout, width, height),
        );
      }
    }
    last = state;
    if (start > 200 && Number(share) > 0.5) settled ||= now;
    else settled = 0;
  }
}
