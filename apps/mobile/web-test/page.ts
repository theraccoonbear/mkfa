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
import { colours as palette } from '../src/colours.ts';
import { MAP_STYLE_URL, plainColour } from '../src/mapStyle.ts';
import { syntheticRoute } from '../src/syntheticRoute.ts';
import { openPage } from './browser.ts';
import { checkGpx } from './gpx.ts';
import { checkRecorder } from './record.ts';
import { checkLand } from './land.ts';
import { answerLand, LAND_SERVICES } from '../e2e/land-stand-in.mts';
import { answer, ground, land, SERVICE, STYLE_URL, TERRAIN } from '../e2e/stand-in.mts';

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

assert.equal(STYLE_URL, MAP_STYLE_URL, 'the stand-in answers what the app asks for');
const page = await openPage('http://127.0.0.1:9222');
const errors: string[] = [];
/** When the style was asked for, in milliseconds. */
let styleRequests: number[] = [];
const landAsked: string[] = [];
let down: 'nothing' | 'everything' | 'answers' | 'tiles' = 'nothing';
page.on('Runtime.exceptionThrown', (event) => errors.push(JSON.stringify(event)));
page.on('Runtime.consoleAPICalled', (event: { type: string }) => {
  if (event.type === 'error') errors.push(JSON.stringify(event));
});
page.on('Log.entryAdded', ({ entry }: { entry: { level: string; text: string; url?: string } }) => {
  // The browser itself reports the requests that are made to fail here.
  const outside = [SERVICE, TERRAIN, ...LAND_SERVICES].some((service) =>
    entry.url?.startsWith(service),
  );
  if (outside && entry.text.includes('ERR_INTERNET_DISCONNECTED')) return;
  if (entry.level === 'error') errors.push(JSON.stringify(entry));
});
page.on(
  'Fetch.requestPaused',
  ({ requestId, request }: { requestId: string; request: { url: string; postData?: string } }) => {
    const isStyle = request.url === MAP_STYLE_URL;
    if (isStyle) styleRequests.push(Date.now());
    const form = request.postData ?? '';
    const found = answerLand(request.url, form);
    if (found) landAsked.push(form);
    const answered = found
      ? { type: 'application/json', body: Buffer.from(JSON.stringify(found)) }
      : answer(request.url);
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
// As when the page has cancelled a request before it is answered.
await page.send('Fetch.continueRequest', { requestId: 'cancelled' });
const width = 800;
const height = 600;
await page.send('Emulation.setDeviceMetricsOverride', {
  width,
  height,
  deviceScaleFactor: 1,
  mobile: false,
});
// Without locks nothing can be recorded, so that the list has the examples.
const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: 'delete Navigator.prototype.locks',
});
async function open(state: typeof down, path = '') {
  down = state;
  styleRequests = [];
  // By way of an empty page, because another fragment alone does not load the page again.
  for (const url of ['about:blank', `${origin}${base}/${path}`]) {
    // A screenshot during the navigation fails.
    const loaded = new Promise<void>((resolve) => page.on('Page.loadEventFired', () => resolve()));
    await page.send('Page.navigate', { url });
    await loaded;
  }
}

const hex = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
const colours = {
  ground,
  land,
  plain: hex(plainColour),
  position: hex(palette.publicLandBlue),
  parcel: hex(palette.nearBlack),
  start: hex(palette.raspberry),
};
type Seen = Record<keyof typeof colours | 'route' | 'left' | 'top' | 'right' | 'bottom', number>;

async function look(name = 'web-test', mapOnly = false) {
  const clip = mapOnly && {
    ...((await page.evaluate(`(({ x, y, width, height }) => ({ x, y, width, height }))(
      document.querySelector('canvas').getBoundingClientRect())`)) as object),
    scale: 1,
  };
  const { data } = await page.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip && { clip }),
  });
  await writeFile(`build/${name}.png`, Buffer.from(String(data), 'base64'));
  return measure(String(data));
}

/** Pixels per colour in a picture of the page, and the box around those of the route. */
async function measure(data: string) {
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
    const seen = { ground: 0, land: 0, plain: 0, position: 0, parcel: 0, start: 0, route: 0, left: image.width, top: image.height, right: 0, bottom: 0 };
    for (let i = 0; i < data.length; i += 4) {
      for (const [name, colour] of colours) if (near(i, colour)) seen[name]++;
      if (!near(i, ${JSON.stringify(hex(palette.brightRaspberry))})) continue;
      const x = (i / 4) % image.width, y = Math.floor(i / 4 / image.width);
      seen.route++;
      seen.left = Math.min(seen.left, x); seen.right = Math.max(seen.right, x);
      seen.top = Math.min(seen.top, y); seen.bottom = Math.max(seen.bottom, y);
    }
    return seen;
  })()`)) as Seen;
}

/** What the browser has shown since a screencast began. A look alone misses what is gone for a moment. */
let frames: string[] = [];
page.on('Page.screencastFrame', ({ data, sessionId }: { data: string; sessionId: number }) => {
  frames.push(data);
  void page.send('Page.screencastFrameAck', { sessionId });
});

async function checkFrames(name: string) {
  await page.send('Page.stopScreencast');
  assert.ok(frames.length > 1, 'the change of the map was seen');
  for (const frame of frames) {
    if ((await measure(frame)).route > 500) continue;
    await writeFile(`build/${name}.png`, Buffer.from(frame, 'base64'));
    assert.fail('the route is in every frame while the map changes');
  }
}

/**
 * Looks until most of the page, or of the map if it is smaller, has a colour,
 * with the route on it.
 */
async function wait(
  colour: keyof typeof colours,
  { routeStays = false, area = width * height, name = 'web-test' } = {},
): Promise<Seen> {
  // The route is drawn tile by tile, so it counts once two looks give the same.
  let before = '';
  if (routeStays) {
    frames = [];
    await page.send('Page.startScreencast', { format: 'png' });
  }
  for (let tries = 0; ; tries++) {
    const seen = await look(name);
    const settled = before === JSON.stringify(where(seen));
    before = JSON.stringify(where(seen));
    const drawn = seen.route > 500;
    if (routeStays) assert.ok(drawn, 'the route stays while the map changes');
    if (seen[colour] > area / 2 && drawn && settled) {
      if (routeStays) await checkFrames(name);
      return seen;
    }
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
    const live = document.querySelectorAll('#root [aria-live=polite]:not([role=status])');
    if (live.length !== 1) return live.length + ' live regions';
    const line = live[0].firstElementChild;
    if (!line) return null;
    const a = line.getBoundingClientRect();
    const covered = [...document.querySelectorAll('#root *')].filter((element) => {
      if (element === line || element.childElementCount || !element.textContent.trim()) return false;
      // A covered screen.
      if (getComputedStyle(element).visibility !== 'visible') return false;
      const b = element.getBoundingClientRect();
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    });
    return { text: line.textContent, covered: covered.map((element) => element.textContent) };
  })()`);

const where = ({ left, top, right, bottom }: Seen) => ({ left, top, right, bottom });

/** Repeats an expression in the page until it gives what is expected. */
async function becomes(expression: string, expected: unknown, what: string, seconds = 5) {
  let value = await page.evaluate(expression);
  for (
    let tries = 0;
    tries < seconds * 4 && JSON.stringify(value) !== JSON.stringify(expected);
    tries++
  ) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    value = await page.evaluate(expression);
  }
  assert.deepEqual(value, expected, what);
}

/** The labels of the buttons that can be reached: those of a covered screen cannot. */
const buttons = `[...document.querySelectorAll('[role=button]')]
  .filter((button) => getComputedStyle(button).visibility === 'visible')`;
const labels = `${buttons}.map((button) => button.ariaLabel ?? button.textContent)`;
/** Waits for the button, since the screen that has it may still be opening. */
async function press(label: string) {
  const pressed = `((button) => (button?.click(), !!button))(${buttons}.find((button) =>
    (button.ariaLabel ?? button.textContent).includes(${JSON.stringify(label)})))`;
  await becomes(pressed, true, `the button "${label}" is there`);
}
const rows = `${labels}.filter((label) => label.includes('kilometres')).length`;
const says = (text: string) => `document.body.innerText.includes('${text}')`;
const byGround = says('Height of the ground under the route');
const byGps = says('An estimate by GPS');
const examplesNotice = `document.body.innerText.includes('Examples: these recordings are made up')`;

try {
  await checkLand({
    page,
    press,
    becomes,
    look,
    labels,
    asked: landAsked,
    open,
    restore: () => (down = 'nothing'),
  });
  assert.deepEqual(errors, [], 'the page logged errors');

  await open('nothing');
  await becomes('document.querySelectorAll("canvas").length', 1, 'the map is there');
  // The canvas is there before the request arrives here, so the map is drawn first.
  for (let tries = 0; (await look('web-test-first')).land < 100_000; tries++) {
    assert.ok(tries < 60, 'the first map is drawn');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(styleRequests.length, 1, 'the map asks for its style once');

  let metres = 0;
  syntheticRoute.slice(1).forEach((to, i) => {
    const from = syntheticRoute[i];
    const s12 = from && geodesic.Geodesic.WGS84.Inverse(from.lat, from.lon, to.lat, to.lon).s12;
    if (s12 === undefined) throw new Error('GeographicLib returned no distance');
    metres += s12;
  });
  const credit = ['OpenFreeMap', '© OpenMapTiles', 'Data from OpenStreetMap'];
  assert.deepEqual(await readable(credit), credit, 'the credit is readable');

  const models = () => requested.filter((path) => path.includes('geoid')).length;
  assert.equal(models(), 0, 'the first screen does not load the model of sea level');
  await press('Recordings');
  await becomes(rows, 3, 'the list shows the examples with their numbers');
  await look('web-test-list');
  assert.equal(await page.evaluate(examplesNotice), true, 'the list says that they are examples');
  const newest = ((await page.evaluate(labels)) as string[]).find((label) =>
    label.includes('kilometres'),
  );
  assert.ok(
    newest?.endsWith(`${(metres / 1000).toFixed(2)} kilometres, 1 hour 24 minutes`),
    `the newest example is one lap: ${newest}`,
  );

  await press('1 hour 24 minutes');
  await becomes('location.hash', '#/recordings/3', 'the address names the recording');
  const canvasArea = `(({ width, height }) => width * height)(
    document.querySelector('canvas').getBoundingClientRect())`;
  const small = { area: Number(await page.evaluate(canvasArea)), name: 'web-test-recording' };
  const recording = await wait('land', small);
  assert.equal(await page.evaluate(examplesNotice), true, 'it is marked as an example');
  const profile = `document.querySelector('[role=img][aria-label^="Elevation profile"]')`;
  const inUnits = (length: number, unit: string) =>
    becomes(
      `${profile}?.ariaLabel.startsWith('Elevation profile over ${(metres / length).toFixed(2)} ${unit}')`,
      true,
      `the elevation profile is there, in ${unit}`,
    );
  await inUnits(1000, 'kilometres');
  await becomes(byGround, true, 'its heights are those of the ground');
  const credits = await page.evaluate(
    `[...document.querySelectorAll('[role=link]')].some((link) => link.textContent === 'Terrain Tiles')`,
  );
  assert.equal(credits, true, 'the credit of the terrain tiles');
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

  await checkGpx({ page, press, becomes, look });
  await becomes(rows, 3, 'the list has the examples again');

  await press('1 hour 24 minutes');
  await becomes(`${labels}.length`, 5, 'the list cannot be reached under the recording');
  await press('Delete recording');
  await becomes(labels, ['Back', 'Delete', 'Keep'], 'deleting asks first');
  await press('Delete');
  await becomes(rows, 2, 'the deleted recording is not in the list');
  await press('Back');
  await becomes('location.hash', '', 'back at the start');

  // A link to a recording has no history of this page behind it.
  await page.evaluate("location.replace('#/recordings/2')");
  await becomes(
    labels,
    ['Back', 'Show as recorded', 'Download as GPX', 'Download raw data', 'Delete recording'],
    'a link opens the recording',
  );
  await press('Back');
  await becomes(rows, 2, 'and back leads to the list');
  assert.equal(models(), 1, 'the model of sea level is loaded once');

  // Without a network, which comes back later.
  const missing = { text: 'The map is not available.', covered: [] };
  await open('everything', '#/recordings/3');
  const drawnAlone = await wait('plain', small);
  assert.deepEqual(where(drawnAlone), where(recording));
  assert.deepEqual(await notice(), missing);
  const noticeEnd = `document.querySelector('#root [aria-live=polite]').getBoundingClientRect().bottom`;
  assert.ok(
    Number(await page.evaluate(noticeEnd)) < drawnAlone.top,
    'the notice is above the route',
  );
  assert.deepEqual(await readable(credit), [], 'no credit where there is no map');
  await becomes(byGps, true, 'without a network the climb is one by GPS');
  while (styleRequests.length < 3) await new Promise((resolve) => setTimeout(resolve, 100));
  const [first = 0, second = 0, third = 0] = styleRequests;
  assert.ok(second - first > 1900 && third - second > 3900, `growing pauses: ${styleRequests}`);
  down = 'nothing';
  const mapped = await wait('land', { ...small, routeStays: true });
  assert.deepEqual(where(mapped), where(recording), 'the route has not moved');
  assert.deepEqual(await readable(credit), credit, 'the credit is back');
  assert.equal(await notice(), null);
  await becomes(byGround, true, 'the heights of the ground come by themselves', 40);

  // With a server that takes the request and says nothing.
  await open('answers', '#/recordings/3');
  await wait('plain', small);
  await becomes(byGps, true, 'the climb does not wait for the heights of the ground');
  down = 'nothing';
  assert.deepEqual(where(await wait('land', { ...small, routeStays: true })), where(recording));

  // With the style, but without its tiles.
  await open('tiles', '#/recordings/3');
  await wait('ground', small);
  assert.deepEqual(await notice(), { text: 'Parts of the map are not available.', covered: [] });
  assert.deepEqual(await readable(credit), credit, 'a map with gaps keeps its credit');
  down = 'nothing';
  await wait('land', { ...small, routeStays: true });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(await notice(), null);
  assert.deepEqual(errors, [], 'the page logged errors');

  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  await checkRecorder({
    page,
    url: `${origin}${base}/`,
    press,
    labels,
    becomes,
    look,
    asked: landAsked,
    connected: (on) => (down = on ? 'nothing' : 'everything'),
  });
  assert.deepEqual(errors, [], 'the page logged errors');
} catch (error) {
  console.error(`FAIL ${base}/`, error, errors);
  process.exit(1);
}
console.log(
  `ok   ${base}/ shows the map, answers from PAD-US, the credit and the recordings, with a network and without, and records`,
);
process.exit(0);
