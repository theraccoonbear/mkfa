/** What a stand-in for the tile server answers, in the tests of all platforms. */
import { crc32, deflateSync } from 'node:zlib';

/** Where the app looks for its map; the web test compares it with the app's source. */
export const HOST = 'tiles.openfreemap.org';
export const SERVICE = `https://${HOST}`;
export const STYLE_URL = `${SERVICE}/styles/liberty`;

export const ground = [80, 120, 200] as const;
export const land = [0, 160, 80] as const;

/** A style whose tiles cover its background. */
const style = {
  version: 8,
  sources: {
    land: { type: 'raster', tiles: [`${SERVICE}/test/{z}/{x}/{y}.png`], tileSize: 256 },
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': `rgb(${ground.join()})` } },
    { id: 'land', type: 'raster', source: 'land', paint: { 'raster-fade-duration': 0 } },
  ],
};

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}

function png(size: number, colour: readonly number[]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  const row = [0, ...Array.from({ length: size }, () => colour).flat()];
  const pixels = Buffer.from(Array.from({ length: size }, () => row).flat());
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const tile = png(256, land);

/** The answer to a request, or undefined for one that the app should not make. */
export function answer(url: string): { type: string; body: Buffer } | undefined {
  if (url === STYLE_URL) {
    return { type: 'application/json', body: Buffer.from(JSON.stringify(style)) };
  }
  if (url.startsWith(`${SERVICE}/test/`)) return { type: 'image/png', body: tile };
  return undefined;
}
