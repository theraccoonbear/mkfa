/**
 * Opens the built page in a real browser and checks what it shows. Run by
 * scripts/web-test.sh in a container without network access; the map style is
 * a local one, so the tile service is never called.
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import geodesic from 'geographiclib-geodesic';
import { MAP_STYLE_URL, routePadding } from '../src/mapStyle.ts';
import { syntheticRoute } from '../src/syntheticRoute.ts';
import { openPage } from './browser.ts';

const [root, base] = process.argv.slice(2);
if (!root || base === undefined) throw new Error('usage: page.ts DIRECTORY BASE_PATH');

const types: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
};
const requested: string[] = [];
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  requested.push(pathname);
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

const background = [0, 160, 80];
const style = {
  version: 8,
  sources: {},
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': `rgb(${background.join()})` },
    },
  ],
};

const page = await openPage('http://127.0.0.1:9222');
const errors: string[] = [];
let styleRequests = 0;
page.on('Runtime.exceptionThrown', (event) => errors.push(JSON.stringify(event)));
page.on('Runtime.consoleAPICalled', (event: { type: string }) => {
  if (event.type === 'error') errors.push(JSON.stringify(event));
});
page.on('Log.entryAdded', ({ entry }: { entry: { level: string } }) => {
  if (entry.level === 'error') errors.push(JSON.stringify(entry));
});
page.on(
  'Fetch.requestPaused',
  ({ requestId, request }: { requestId: string; request: { url: string } }) => {
    if (request.url === MAP_STYLE_URL) {
      styleRequests++;
      void page.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'access-control-allow-origin', value: '*' },
          { name: 'content-type', value: 'application/json' },
        ],
        body: Buffer.from(JSON.stringify(style)).toString('base64'),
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
// A screenshot during the navigation fails.
const loaded = new Promise<void>((resolve) => page.on('Page.loadEventFired', () => resolve()));
await page.send('Page.navigate', { url: `${origin}${base}/` });
await loaded;

/** Pixels per colour in a screenshot, and the box around those of the route. */
async function look(name = 'web-test') {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`build/${name}.png`, Buffer.from(String(data), 'base64'));
  return (await page.evaluate(`(async () => {
    const image = new Image();
    image.src = 'data:image/png;base64,${data}';
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const near = (i, colour) => colour.every((c, k) => Math.abs(data[i + k] - c) < 8);
    const seen = { background: 0, route: 0, left: image.width, top: image.height, right: 0, bottom: 0 };
    for (let i = 0; i < data.length; i += 4) {
      if (near(i, [${background.join()}])) seen.background++;
      if (!near(i, [0xd6, 0x33, 0x6c])) continue;
      const x = (i / 4) % image.width, y = Math.floor(i / 4 / image.width);
      seen.route++;
      seen.left = Math.min(seen.left, x); seen.right = Math.max(seen.right, x);
      seen.top = Math.min(seen.top, y); seen.bottom = Math.max(seen.bottom, y);
    }
    return seen;
  })()`)) as Record<'background' | 'route' | 'left' | 'top' | 'right' | 'bottom', number>;
}

async function lookAtRoute(name?: string) {
  let seen = await look(name);
  for (let tries = 0; tries < 60 && (seen.route === 0 || seen.background === 0); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    seen = await look(name);
  }
  return seen;
}

/** Repeats an expression in the page until it gives what is expected. */
async function becomes(expression: string, expected: unknown, what: string) {
  let value = await page.evaluate(expression);
  for (let tries = 0; tries < 20 && JSON.stringify(value) !== JSON.stringify(expected); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    value = await page.evaluate(expression);
  }
  assert.deepEqual(value, expected, what);
}

/** The labels of the buttons that can be reached: those of a covered screen cannot. */
const buttons = `[...document.querySelectorAll('[role=button]')]
  .filter((button) => getComputedStyle(button).visibility === 'visible')`;
const labels = `${buttons}.map((button) => button.ariaLabel ?? button.textContent)`;
const press = (label: string) =>
  page.evaluate(`${buttons}.find((button) => 
    (button.ariaLabel ?? button.textContent).includes(${JSON.stringify(label)})).click()`);
const rows = `${labels}.filter((label) => label.includes('kilometres')).length`;
const examplesNotice = `document.body.innerText.includes('Examples: these recordings are made up')`;

try {
  const seen = await lookAtRoute();
  assert.deepEqual(errors, [], 'the page logged errors');
  assert.equal(styleRequests, 1, 'the map asks for its style once');

  let metres = 0;
  syntheticRoute.slice(1).forEach((to, i) => {
    const from = syntheticRoute[i];
    const s12 = from && geodesic.Geodesic.WGS84.Inverse(from.lat, from.lon, to.lat, to.lon).s12;
    if (s12 === undefined) throw new Error('GeographicLib returned no distance');
    metres += s12;
  });
  const texts = [
    `${(metres / 1000).toFixed(2)} km`,
    'OpenFreeMap',
    '© OpenMapTiles',
    'Data from OpenStreetMap',
  ];
  // elementFromPoint finds only what is inside the window and not covered.
  const visible = await page.evaluate(`${JSON.stringify(texts)}.filter((text) =>
    [...document.querySelectorAll('#root *')].some((element) => {
      if (element.childElementCount || element.textContent.trim() !== text) return false;
      const { x, y, width, height } = element.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === element;
    }))`);
  assert.deepEqual(visible, texts, 'the distance and the credit are readable');

  const canvas = await page.evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('canvas').getBoundingClientRect();
    return [x, y, width, height];
  })()`);
  assert.deepEqual(canvas, [0, 0, width, height], 'the map fills the window');
  assert.ok(seen.background > (width * height) / 2, 'the map draws its style');
  assert.ok(seen.route > 1000, 'the map draws the route');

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

  const models = () => requested.filter((path) => path.includes('geoid')).length;
  assert.equal(models(), 0, 'the first screen does not load the model of sea level');
  await press('Recordings');
  await becomes(rows, 3, 'the list shows the examples with their numbers');
  await look('web-test-list');
  assert.equal(await page.evaluate(examplesNotice), true, 'the list says that they are examples');
  const [, newest] = (await page.evaluate(labels)) as string[];
  assert.ok(
    newest?.endsWith(`${(metres / 1000).toFixed(2)} kilometres, 1 hour 24 minutes`),
    `the newest example is one lap: ${newest}`,
  );

  await press('1 hour 24 minutes');
  await becomes('location.hash', '#/recordings/3', 'the address names the recording');
  assert.ok((await lookAtRoute('web-test-recording')).route > 500, 'its route is on the map');
  assert.equal(await page.evaluate(examplesNotice), true, 'it is marked as an example');
  const profile = `document.querySelector('[role=img][aria-label^="Elevation profile"]')`;
  const inUnits = (length: number, unit: string) =>
    becomes(
      `${profile}?.ariaLabel.startsWith('Elevation profile over ${(metres / length).toFixed(2)} ${unit}')`,
      true,
      `the elevation profile is there, in ${unit}`,
    );
  await inUnits(1000, 'kilometres');
  await page.evaluate(`${profile}.scrollIntoView()`);
  await look('web-test-profile');
  const choose = (units: string) =>
    page.evaluate(`[...document.querySelectorAll('[role=radio]')].findLast((radio) =>
      radio.textContent === '${units}').click()`);
  await choose('Miles');
  await inUnits(1609.344, 'miles');
  await choose('Kilometres');
  await page.evaluate('history.back()');
  await becomes(rows, 3, 'the back button of the browser leads to the list');

  await press('1 hour 24 minutes');
  await becomes(`${labels}.length`, 2, 'the list cannot be reached under the recording');
  await press('Delete recording');
  await becomes(labels, ['Back', 'Delete', 'Keep'], 'deleting asks first');
  await press('Delete');
  await becomes(rows, 2, 'the deleted recording is not in the list');
  await press('Back');
  await becomes('location.hash', '', 'back at the start');

  // A link to a recording has no history of this page behind it.
  await page.evaluate("location.replace('#/recordings/2')");
  await becomes(labels, ['Back', 'Delete recording'], 'a link opens the recording');
  await press('Back');
  await becomes(rows, 2, 'and back leads to the list');
  assert.equal(models(), 1, 'the model of sea level is loaded once');
  assert.deepEqual(errors, [], 'the page logged errors');
} catch (error) {
  console.error(`FAIL ${base}/`, error, errors);
  process.exit(1);
}
console.log(
  `ok   ${base}/ shows the distance, the credit, the route on the map and the recordings`,
);
process.exit(0);
