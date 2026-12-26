import { unzlibSync } from 'fflate';
import { SafeError } from '../safe-error.ts';

// Reads the one kind of PNG that the terrain tiles are: 8 bits for each of red,
// green and blue, or alpha too, and not interlaced. A canvas would do it in the
// browser, but may change the colours, and here every bit is a height.

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RGB = 2;
const RGBA = 6;

export interface Pixels {
  /** Bytes for each pixel, of which the first three are red, green and blue. */
  readonly channels: number;
  /** Row after row from the top. */
  readonly data: Uint8Array;
}

/** The pixels of a square picture; throws for one that is damaged, of another kind or size. */
export function readPng(file: Uint8Array, size: number): Pixels {
  if (SIGNATURE.some((byte, i) => file[i] !== byte)) throw new SafeError('not a PNG file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const parts: Uint8Array[] = [];
  let channels = 0;
  for (let at = SIGNATURE.length; at + 12 <= file.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const start = at + 8;
    at = start + length + 4;
    if (at > file.length) break;
    if (type === 'IHDR' && length === 13) {
      const colour = file[start + 9];
      const plain = file[start + 8] === 8 && file[start + 12] === 0;
      const square = view.getUint32(start) === size && view.getUint32(start + 4) === size;
      if (plain && square) channels = colour === RGB ? 3 : colour === RGBA ? 4 : 0;
      if (channels === 0) throw new SafeError('not the kind of PNG expected');
    } else if (type === 'IDAT') parts.push(file.subarray(start, start + length));
    else if (type === 'IEND') return { channels, data: unfilter(inflate(parts), size, channels) };
  }
  throw new SafeError('the PNG file is cut off');
}

function inflate(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  try {
    return unzlibSync(all);
  } catch {
    throw new SafeError('the PNG file is damaged');
  }
}

/** Undoes the filters of https://www.w3.org/TR/png-3/#9Filters. */
function unfilter(rows: Uint8Array, size: number, channels: number): Uint8Array {
  const width = size * channels;
  if (channels === 0 || rows.length !== size * (width + 1)) {
    throw new SafeError('the PNG file is damaged');
  }
  const data = new Uint8Array(size * width);
  for (let row = 0; row < size; row++) {
    const filter = rows[row * (width + 1)] as number;
    if (filter > 4) throw new SafeError('the PNG file is damaged');
    const from = row * (width + 1) + 1;
    const to = row * width;
    for (let i = 0; i < width; i++) {
      const left = i < channels ? 0 : (data[to + i - channels] as number);
      const up = row === 0 ? 0 : (data[to + i - width] as number);
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const corner = i < channels || row === 0 ? 0 : (data[to + i - width - channels] as number);
        predicted = paeth(left, up, corner);
      }
      data[to + i] = (rows[from + i] as number) + predicted;
    }
  }
  return data;
}

function paeth(left: number, up: number, corner: number): number {
  const estimate = left + up - corner;
  const a = Math.abs(estimate - left);
  const b = Math.abs(estimate - up);
  const c = Math.abs(estimate - corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}
