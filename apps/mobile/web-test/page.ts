/**
 * Opens the built page in a real browser and checks what it shows. Run by
 * scripts/web-test.sh in a container without network access; the map style and
 * its tiles are answered here, so the tile service is never called.
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import geodesic from 'geographiclib-geodesic';
import { MAP_STYLE_URL, plainColour, routePadding } from '../src/mapStyle.ts';
import { syntheticRoute } from '../src/syntheticRoute.ts';
import { openPage } from './browser.ts';
import { answer, ground, land, SERVICE, STYLE_URL } from '../e2e/stand-in.mts';

const [root, base] = process.argv.slice(2);
if (!root || base === undefined) throw new Error('usage: page.ts DIRECTORY BASE_PATH');

const types: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
};
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  try {
    if (!pathname.startsWith(`${base}/`)) throw new Error('outside the base path');
    const path = normalize(pathname.slice(base.length)).replace(/\/$/, '/index.html');
    const body = await readFile(join(root, path));
    response.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/plain' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise<void>((resolve) => server.listen(8080, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:8080';

assert.equal(STYLE_URL, MAP_STYLE_URL, 'the stand-in answers what the app asks for');
const page = await openPage('http://127.0.0.1:9222');
const errors: string[] = [];
/** When the style was asked for, in milliseconds. */
let styleRequests: number[] = [];
let down: 'nothing' | 'everything' | 'answers' | 'tiles' = 'nothing';
page.on('Runtime.exceptionThrown', (event) => errors.push(JSON.stringify(event)));
page.on('Runtime.consoleAPICalled', (event: { type: string }) => {
  if (event.type === 'error') errors.push(JSON.stringify(event));
});
page.on('Log.entryAdded', ({ entry }: { entry: { level: string; text: string; url?: string } }) => {
  // The browser itself reports the requests that are made to fail here.
  if (entry.url?.startsWith(SERVICE) && entry.text.includes('ERR_INTERNET_DISCONNECTED')) return;
  if (entry.level === 'error') errors.push(JSON.stringify(entry));
});
page.on(
  'Fetch.requestPaused',
  ({ requestId, request }: { requestId: string; request: { url: string } }) => {
    const isStyle = request.url === MAP_STYLE_URL;
    if (isStyle) styleRequests.push(Date.now());
    const answered = answer(request.url);
    if (answered && down === 'answers') return;
    if (answered && (down === 'everything' || (down === 'tiles' && !isStyle))) {
      void page.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    } else if (answered) {
      void page.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'access-control-allow-origin', value: '*' },
          { name: 'content-type', value: answered.type },
        ],
        body: answered.body.toString('base64'),
      });
    } else if (/^(blob|data):/.test(request.url) || request.url.startsWith(`${origin}${base}/`)) {
      void page.send('Fetch.continueRequest', { requestId });
    } else {
      errors.push(`unexpected request: ${request.url}`);
      void page.send('Fetch.failRequest', { requestId, errorReason: 'AccessDenied' });
    }
  },
);
for (const domain of ['Runtime', 'Log', 'Page', 'Fetch']) await page.send(`${domain}.enable`);
const width = 800;
const height = 600;
await page.send('Emulation.setDeviceMetricsOverride', {
  width,
  height,
  deviceScaleFactor: 1,
  mobile: false,
});
async function open(state: typeof down) {
  down = state;
  styleRequests = [];
  // A screenshot during the navigation fails.
  const loaded = new Promise<void>((resolve) => page.on('Page.loadEventFired', () => resolve()));
  await page.send('Page.navigate', { url: `${origin}${base}/` });
  await loaded;
}

const hex = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
const colours = { ground, land, plain: hex(plainColour) };
type Seen = Record<keyof typeof colours | 'route' | 'left' | 'top' | 'right' | 'bottom', number>;

/** Pixels per colour in a screenshot, and the box around those of the route. */
async function look() {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  await writeFile('build/web-test.png', Buffer.from(String(data), 'base64'));
  return (await page.evaluate(`(async () => {
    const colours = Object.entries(${JSON.stringify(colours)});
    const image = new Image();
    image.src = 'data:image/png;base64,${data}';
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const near = (i, colour) => colour.every((c, k) => Math.abs(data[i + k] - c) < 8);
    const seen = { ground: 0, land: 0, plain: 0, route: 0, left: image.width, top: image.height, right: 0, bottom: 0 };
    for (let i = 0; i < data.length; i += 4) {
      for (const [name, colour] of colours) if (near(i, colour)) seen[name]++;
      if (!near(i, [0xd6, 0x33, 0x6c])) continue;
      const x = (i / 4) % image.width, y = Math.floor(i / 4 / image.width);
      seen.route++;
      seen.left = Math.min(seen.left, x); seen.right = Math.max(seen.right, x);
      seen.top = Math.min(seen.top, y); seen.bottom = Math.max(seen.bottom, y);
    }
    return seen;
  })()`)) as Seen;
}

/** Looks until most of the page has a colour, with the route on it. */
async function wait(colour: keyof typeof colours, routeStays = false): Promise<Seen> {
  for (let tries = 0; ; tries++) {
    const seen = await look();
    if (routeStays) assert.ok(seen.route > 1000, 'the route stays while the map changes');
    if (seen[colour] > (width * height) / 2 && seen.route > 1000) return seen;
    assert.ok(tries < 60, `the map shows ${colour} and the route: ${JSON.stringify(seen)}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** The texts that can be read: inside the window and not covered. */
const readable = (texts: string[]) =>
  page.evaluate(`${JSON.stringify(texts)}.filter((text) =>
    [...document.querySelectorAll('#root *')].some((element) => {
      if (element.childElementCount || element.textContent.trim() !== text) return false;
      const { x, y, width, height } = element.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === element;
    }))`);

/** The line about the map: what a screen reader is told, and which other texts it covers. */
const notice = () =>
  page.evaluate(`(() => {
    const live = document.querySelectorAll('#root [aria-live=polite]');
    if (live.length !== 1) return live.length + ' live regions';
    const line = live[0].firstElementChild;
    if (!line) return null;
    const a = line.getBoundingClientRect();
    const covered = [...document.querySelectorAll('#root *')].filter((element) => {
      if (element === line || element.childElementCount || !element.textContent.trim()) return false;
      const b = element.getBoundingClientRect();
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    });
    return { text: line.textContent, covered: covered.map((element) => element.textContent) };
  })()`);

const where = ({ left, top, right, bottom }: Seen) => ({ left, top, right, bottom });

try {
  await open('nothing');
  const seen = await wait('land');
  assert.deepEqual(errors, [], 'the page logged errors');
  assert.equal(styleRequests.length, 1, 'the map asks for its style once');

  let metres = 0;
  syntheticRoute.slice(1).forEach((to, i) => {
    const from = syntheticRoute[i];
    const s12 = from && geodesic.Geodesic.WGS84.Inverse(from.lat, from.lon, to.lat, to.lon).s12;
    if (s12 === undefined) throw new Error('GeographicLib returned no distance');
    metres += s12;
  });
  const distance = `${(metres / 1000).toFixed(2)} km`;
  const credit = ['OpenFreeMap', '© OpenMapTiles', 'Data from OpenStreetMap'];
  const texts = [distance, ...credit];
  assert.deepEqual(await readable(texts), texts, 'the distance and the credit are readable');

  const canvas = await page.evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('canvas').getBoundingClientRect();
    return [x, y, width, height];
  })()`);
  assert.deepEqual(canvas, [0, 0, width, height], 'the map fills the window');

  // The camera fits the route's bounds inside the padding; the line is 5 px wide.
  const { left, top, right, bottom } = routePadding;
  const gaps = [
    seen.left - left,
    seen.top - top,
    width - right - 1 - seen.right,
    height - bottom - 1 - seen.bottom,
  ];
  assert.ok(Math.min(...gaps) >= -4, `the route stays inside the padding: ${gaps}`);
  assert.ok(Math.min(...gaps) <= 4, `the route fills the window: ${gaps}`);

  // Without a network, which comes back later.
  await open('everything');
  const alone = await wait('plain');
  assert.deepEqual(where(alone), where(seen), 'the route is where it is on the map');
  assert.deepEqual(await readable(texts), [distance], 'no credit where there is no map');
  const missing = { text: 'The map is not available.', covered: [] };
  assert.deepEqual(await notice(), missing);
  while (styleRequests.length < 3) await new Promise((resolve) => setTimeout(resolve, 100));
  const [first = 0, second = 0, third = 0] = styleRequests;
  assert.ok(second - first > 1900 && third - second > 3900, `growing pauses: ${styleRequests}`);
  down = 'nothing';
  const back = await wait('land', true);
  assert.deepEqual(where(back), where(seen), 'the route has not moved');
  assert.deepEqual(await readable(texts), texts, 'the credit is back');
  assert.equal(await notice(), null);

  // With a server that takes the request and says nothing.
  await open('answers');
  assert.deepEqual(where(await wait('plain')), where(seen));
  down = 'nothing';
  assert.deepEqual(where(await wait('land', true)), where(seen));

  // With the style, but without its tiles.
  await open('tiles');
  assert.deepEqual(where(await wait('ground')), where(seen));
  assert.deepEqual(await notice(), { text: 'Parts of the map are not available.', covered: [] });
  assert.deepEqual(await readable(texts), texts, 'a map with gaps keeps its credit');
  down = 'nothing';
  assert.deepEqual(where(await wait('land', true)), where(seen));
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(await notice(), null);
  assert.deepEqual(errors, [], 'the page logged errors');
} catch (error) {
  console.error(`FAIL ${base}/`, error, errors);
  process.exit(1);
}
console.log(
  `ok   ${base}/ shows the distance, the credit and the route, with the map and without it`,
);
process.exit(0);
