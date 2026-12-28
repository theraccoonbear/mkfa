// Renders the PNGs the app's configuration needs from the brand SVGs (ADR-1138).
// Run with `make brand`; the PNGs in apps/mobile/assets/ are committed.
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const BRAND = 'assets/brand';
const OUT = 'apps/mobile/assets';

function source(path: string): string {
  return readFileSync(`${BRAND}/${path}`, 'utf8');
}

/** The SVG with one exact piece of text replaced; fails when the kit's file changed. */
function replaced(svg: string, from: string, to: string): string {
  const at = svg.indexOf(from);
  if (at < 0 || svg.indexOf(from, at + 1) >= 0) throw new Error(`expected once: ${from}`);
  return svg.slice(0, at) + to + svg.slice(at + from.length);
}

function rgba(svg: string, size: number): { width: number; height: number; pixels: Buffer } {
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
  return { width: image.width, height: image.height, pixels: Buffer.from(image.pixels) };
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** An 8-bit PNG, RGB when every pixel is opaque, RGBA otherwise. */
function png(width: number, height: number, pixels: Buffer): Buffer {
  let opaque = true;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) opaque = false;
  const channels = opaque ? 3 : 4;
  const rows = Buffer.alloc(height * (1 + width * channels));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * channels);
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      pixels.copy(rows, row + 1 + x * channels, from, from + channels);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = opaque ? 2 : 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Dark ink on white becomes ink of one colour whose opacity is its darkness. */
function inkToAlpha(pixels: Buffer, [r, g, b]: [number, number, number]): Buffer {
  for (let i = 0; i < pixels.length; i += 4) {
    const light =
      ((pixels[i] ?? 0) * 299 + (pixels[i + 1] ?? 0) * 587 + (pixels[i + 2] ?? 0) * 114) / 1000;
    pixels[i] = r;
    pixels[i + 1] = g;
    pixels[i + 2] = b;
    pixels[i + 3] = Math.round(255 - light);
  }
  return pixels;
}

function save(name: string, image: { width: number; height: number; pixels: Buffer }): void {
  writeFileSync(`${OUT}/${name}`, png(image.width, image.height, image.pixels));
  console.log(`${OUT}/${name} ${image.width}x${image.height}`);
}

// Expo resizes these for each platform; 1024 px is the size its documentation asks for.
const SIZE = 1024;

save('icon.png', rgba(source('app-icon/app-icon.svg'), SIZE));

// The adaptive icon's foreground without its flat ground, which becomes the background colour.
const foreground = replaced(
  source('icon-variants/android-foreground.svg'),
  '<rect width="1024" height="1024" fill="#A61E4D"/>',
  '',
);
save('adaptive-foreground.png', rgba(foreground, SIZE));

// Android uses only the opacity of the monochrome layer and colours it itself.
const themed = rgba(source('icon-variants/android-themed.svg'), SIZE);
save('adaptive-monochrome.png', { ...themed, pixels: inkToAlpha(themed.pixels, [0, 0, 0]) });

// The launch screen's symbol, cut to its square, on a transparent ground; the
// raspberry ground is the splash screen's background colour.
const launch = replaced(
  replaced(
    source('icon-variants/launch-screen.svg'),
    '<rect width="1080" height="1920" fill="#A61E4D"/>',
    '',
  ),
  'viewBox="0 0 1080 1920" width="1080" height="1920"',
  'viewBox="330 750 420 420" width="420" height="420"',
);
save('splash-icon.png', rgba(launch, SIZE));

// Expo makes favicon.ico from this at 16, 32 and 48 px.
save('favicon.png', rgba(source('icon-variants/favicon.svg'), 48));
