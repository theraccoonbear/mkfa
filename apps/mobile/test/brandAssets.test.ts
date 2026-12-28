import app from '../app.json';

// Not imported: with the types of Node, those of the app would change.
const { readFileSync } = jest.requireActual<{ readFileSync(path: string): Uint8Array }>('node:fs');
const { inflateSync } = jest.requireActual<{ inflateSync(data: Uint8Array): Uint8Array }>(
  'node:zlib',
);
const latin1 = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** Size, colour type and the first pixel of a PNG (row 0's first pixel is stored unfiltered). */
function png(path: string): { width: number; height: number; alpha: boolean; corner: number[] } {
  // Jest runs in the directory of the app, where the paths of app.json start.
  const bytes = readFileSync(path);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(latin1(bytes.subarray(1, 4))).toBe('PNG');
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const type = bytes[25];
  const idat: number[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    if (latin1(bytes.subarray(at + 4, at + 8)) === 'IDAT') {
      idat.push(...bytes.subarray(at + 8, at + 8 + length));
    }
    at += 12 + length;
  }
  const channels = type === 6 ? 4 : 3;
  const corner = [...inflateSync(Uint8Array.from(idat)).subarray(1, 1 + channels)];
  return { width, height, alpha: type === 6, corner };
}

const splash = (
  app.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen') as
    unknown[] | undefined
)?.[1] as { image: string; backgroundColor: string } | undefined;

describe('brand images in app.json (#138)', () => {
  test('the app icon is square, 1024 px and opaque, as the App Store requires', () => {
    expect(png(app.expo.icon)).toMatchObject({ width: 1024, height: 1024, alpha: false });
  });

  test('the adaptive icon layers are square and transparent outside the symbol', () => {
    const { foregroundImage, monochromeImage, backgroundColor } = app.expo.android.adaptiveIcon;
    for (const path of [foregroundImage, monochromeImage]) {
      const image = png(path);
      expect(image).toMatchObject({ width: 1024, height: 1024, alpha: true });
      expect(image.corner[3]).toBe(0);
    }
    expect(backgroundColor).toBe('#A61E4D');
  });

  test('the launch image is transparent on the raspberry ground', () => {
    expect(splash?.backgroundColor).toBe('#A61E4D');
    const image = png(splash?.image ?? '');
    expect(image.alpha).toBe(true);
    expect(image.corner[3]).toBe(0);
  });

  test('the favicon is a 48 px square, the largest size Expo puts in favicon.ico', () => {
    expect(png(app.expo.web.favicon)).toMatchObject({ width: 48, height: 48 });
  });
});
