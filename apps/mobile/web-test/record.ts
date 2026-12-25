/** Records a computed walk in the built page, with positions from the browser's own emulation. */
import assert from 'node:assert/strict';
import geodesic from 'geographiclib-geodesic';
import { openPage, type Page } from './browser.ts';

const { WGS84 } = geodesic.Geodesic;
/** Height of the geoid at the start of the walk, by GeoidEval of GeographicLib with egm2008-1. */
const GEOID_HEIGHT = -35.3829;

/** So many metres along a line in Devil's Lake State Park. */
const at = (metres: number) => {
  const { lat2, lon2 } = WGS84.Direct(43.418, -89.745, 60, metres);
  if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib gave no point');
  return { latitude: lat2, longitude: lon2 };
};

export async function checkRecorder({
  page,
  url,
  press,
  labels,
  becomes,
  look,
}: {
  page: Page;
  url: string;
  press: (label: string) => Promise<unknown>;
  labels: string;
  becomes: (expression: string, expected: unknown, what: string) => Promise<void>;
  look: (name: string) => Promise<{ route: number }>;
}) {
  const says = (text: string) => `!!document.body?.innerText.includes(${JSON.stringify(text)})`;
  const size = (width: number, height: number) =>
    page.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  const allow = (setting: 'granted' | 'denied') =>
    page.send('Browser.setPermission', {
      permission: { name: 'geolocation' },
      setting,
      origin: new URL(url).origin,
    });
  const load = async () => {
    const loaded = new Promise<void>((resolve) => page.on('Page.loadEventFired', () => resolve()));
    await page.send('Page.navigate', { url: 'about:blank' });
    await loaded;
    await page.send('Page.navigate', { url });
  };
  const fixes = `new Promise((resolve, reject) => {
    const open = indexedDB.open(${JSON.stringify(`mkfa${new URL(url).pathname}`)});
    open.onerror = reject;
    open.onsuccess = () => {
      const all = open.result.transaction('fix').objectStore('fix').getAll();
      all.onsuccess = () => { open.result.close(); resolve(all.result); };
    };
  })`;

  let expected = 0;
  const place = (metres: number, more = {}) =>
    page.send('Emulation.setGeolocationOverride', { ...at(metres), accuracy: 5, ...more });
  /** Until the last fix that is stored is this place. */
  const arrives = (metres: number) =>
    becomes(
      `${fixes}.then((all) => all.at(-1)?.lat)`,
      at(metres).latitude,
      `${metres} m is stored`,
    );
  /** Walks on from where a segment has begun, one position after the other. */
  const walk = async (from: number, to: number, more = {}) => {
    for (let metres = from + 100; metres <= to; metres += 100) {
      await place(metres, more);
      await arrives(metres);
      const a = at(metres - 100);
      const b = at(metres);
      expected += WGS84.Inverse(a.latitude, a.longitude, b.latitude, b.longitude).s12 ?? NaN;
    }
  };
  let recorded = 0;
  let since = 0;
  const running = () => (since = Date.now());
  const rests = () => (recorded += Date.now() - since);

  await size(390, 844);
  await allow('denied');
  await place(0);
  await load();
  await becomes(labels, ['Start', 'Recordings'], 'the recorder is the first screen');
  for (const text of ['only while the page is open', 'sent nowhere', 'private window']) {
    assert.equal(await page.evaluate(says(text)), true, `said before Start: ${text}`);
  }
  await look('web-test-recorder');

  // The examples are apart from the recordings.
  await press('Recordings');
  await becomes(labels, ['Back', 'Open GPX file', 'Show made-up examples'], 'the history is empty');
  await press('Show made-up examples');
  await becomes(`${labels}.length`, 4, 'the examples');
  assert.equal(await page.evaluate(says('Examples: these recordings are made up')), true);
  await press('Back');
  await press('Back');

  await press('Start');
  await becomes(
    says('The browser refuses this page your location'),
    true,
    'a refusal is explained',
  );
  await look('web-test-recorder-denied');
  await allow('granted');
  await press('Ask again');
  await arrives(0);
  running();
  await becomes(labels, ['Pause', 'Stop', 'Recordings'], 'it records');
  await walk(0, 500);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const seen = await look('web-test-recorder-live');
  assert.ok(seen.route > 500, `the route is on the map: ${seen.route}`);

  // Moved by hand, the map stays there until it is asked to follow.
  const mouse = (type: string, x: number) =>
    page.send('Input.dispatchMouseEvent', {
      type,
      x,
      y: 300,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
  await mouse('mousePressed', 100);
  for (let x = 120; x <= 260; x += 20) await mouse('mouseMoved', x);
  await mouse('mouseReleased', 260);
  await becomes(`${labels}.includes('Follow')`, true, 'moved by hand');
  await press('Follow');
  await becomes(`${labels}.includes('Follow')`, false, 'it follows again');

  // Another tab sees it and cannot disturb it.
  const other = await openPage('http://127.0.0.1:9222', url);
  for (let tries = 0; !(await other.evaluate(says('Another tab or window'))); tries++) {
    assert.ok(tries < 40, 'another tab knows who records');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(await other.evaluate(`${labels}.join()`), 'Recordings');
  await other.send('Page.close');
  await page.send('Page.bringToFront');
  await becomes('document.visibilityState', 'visible', 'the first tab is in front again');

  await press('Pause');
  rests();
  await becomes(labels, ['Resume', 'Stop', 'Recordings'], 'paused');
  await place(2000);
  await press('Resume');
  await arrives(2000);
  running();
  await walk(2000, 2300);

  // Loaded again in the middle, as if the page had crashed: the time counts, the way does not.
  await load();
  await becomes(labels, ['Resume', 'Stop', 'Recordings'], 'interrupted');
  assert.equal(await page.evaluate(says('The recording was interrupted at')), true);
  await look('web-test-recorder-interrupted');
  await place(4000, { accuracy: 1400 });
  await press('Resume');
  // After a new page the permission is known, so nothing is asked.
  await arrives(4000);
  await becomes(says('only accurate to about 1.4 km'), true, 'a rough position is kept and named');
  await walk(4000, 4200);
  await press('Stop');
  rests();
  await becomes(labels, ['Start', 'Recordings'], 'stopped');
  await look('web-test-recorder-stopped');
  await press('Recordings');
  await becomes(`${labels}.length`, 3, 'one recording, without examples');
  await look('web-test-recorder-list');
  const distance = `${(expected / 1000).toFixed(2)} km`;
  await becomes(says(distance), true, `the list has the distance of GeographicLib, ${distance}`);
  const [, h = 0, m = 0, s = 0] = (
    /(\d+):(\d\d):(\d\d)/.exec(String(await page.evaluate('document.body.innerText'))) ?? []
  ).map(Number);
  const shown = (h * 60 + m) * 60 + s;
  assert.ok(
    Math.abs(shown - recorded / 1000) < 3,
    `the list has the duration: ${shown} s, by the clock of the test ${recorded / 1000} s`,
  );
  await press('kilometres');
  await becomes(labels, ['Back', 'Download as GPX', 'Delete recording'], 'the recording');
  await size(1280, 800);
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await look('web-test-recorder-recording');
  await press('Delete recording');
  await press('Delete');
  await becomes(`${fixes}.then((all) => all.length)`, 0, 'its fixes are gone too');

  // A browser with Apple's engine gives altitudes above sea level (ADR-1059).
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "Object.defineProperty(Navigator.prototype, 'vendor', { get: () => 'Apple Computer, Inc.' })",
  });
  await place(0, { altitude: 300, altitudeAccuracy: 4 });
  await load();
  await becomes(labels, ['Start', 'Recordings'], 'the recorder again');
  await look('web-test-recorder-wide');
  await press('Start');
  await arrives(0);
  await page.evaluate('new Promise((resolve) => setTimeout(resolve, 1000))');
  await place(100, { altitude: 300, altitudeAccuracy: 4 });
  await arrives(100);
  const altitude = Number(await page.evaluate(`${fixes}.then((all) => all.at(-1).altitude)`));
  // The grid that ships with the app is off by up to a metre nearly everywhere (ADR-1036).
  assert.ok(Math.abs(altitude - (300 + GEOID_HEIGHT)) < 1, `above the ellipsoid: ${altitude}`);
  await press('Stop');
  await becomes(labels, ['Start', 'Recordings'], 'stopped');
}
