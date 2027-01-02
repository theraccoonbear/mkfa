/** Records a computed walk in the built page, with positions from the browser's own emulation. */
import assert from 'node:assert/strict';
import geodesic from 'geographiclib-geodesic';
import { LANDMARKS } from '../../../server/test/land/landmarks.ts';
import { openPage, type Page } from './browser.ts';

const { WGS84 } = geodesic.Geodesic;
/** In a parcel of the state, by GeographicLib 26.5 m from its southern boundary. */
const BLUFF = LANDMARKS.devilsLakeBluff;
/** Height of the geoid at the start of the walk, by GeoidEval of GeographicLib with egm2008-1. */
const GEOID_HEIGHT = -35.3829;

/** So many metres along a line in Devil's Lake State Park. */
const at = (metres: number) => {
  const { lat2, lon2 } = WGS84.Direct(43.418, -89.745, 60, metres);
  if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib gave no point');
  return { latitude: lat2, longitude: lon2 };
};

/** Metres and milliseconds between two positions: 3.4 m/s, the pace of a runner. */
const STEP = 50;
const STEP_MS = 14_500;

export async function checkRecorder({
  page,
  url,
  press,
  labels,
  becomes,
  look,
  asked,
  connected,
}: {
  page: Page;
  url: string;
  press: (label: string) => Promise<unknown>;
  labels: string;
  becomes: (expression: string, expected: unknown, what: string, seconds?: number) => Promise<void>;
  look: (
    name: string,
    mapOnly?: boolean,
  ) => Promise<{ land: number; route: number; parcel: number; position: number }>;
  /** The form of every request to the land services. */
  asked: readonly string[];
  /** Whether the map, the terrain and the land services answer. */
  connected: (on: boolean) => void;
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
  const load = async (path = '#/record') => {
    const loaded = new Promise<void>((resolve) => page.on('Page.loadEventFired', () => resolve()));
    await page.send('Page.navigate', { url: 'about:blank' });
    await loaded;
    await page.send('Page.navigate', { url: `${url}${path}` });
  };
  const all = (store: 'fix' | 'recording') => `new Promise((resolve, reject) => {
    const open = indexedDB.open(${JSON.stringify(`mkfa${new URL(url).pathname}`)});
    open.onerror = reject;
    open.onsuccess = () => {
      const all = open.result.transaction('${store}').objectStore('${store}').getAll();
      all.onsuccess = () => { open.result.close(); resolve(all.result); };
    };
  })`;
  const fixes = all('fix');

  // The test does not run for as long as the walk: the positions come with the time of the walk.
  // It begins later than any Start here, since a position from before Start is not stored.
  const began = Date.now() + 3_600_000;
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const { watchPosition } = Geolocation.prototype;
      Geolocation.prototype.watchPosition = function (found, ...more) {
        return watchPosition.call(this, ({ coords }) =>
          found({ coords, timestamp: Number(sessionStorage.walkTime) }), ...more);
      };
    })()`,
  });

  const askedBefore = asked.length;
  let expected = 0;
  const place = async (metres: number, more = {}) => {
    const time = began + (metres / STEP) * STEP_MS;
    await page.evaluate(`sessionStorage.walkTime = ${time}`);
    await page.send('Emulation.setGeolocationOverride', { ...at(metres), accuracy: 5, ...more });
  };
  /** Until the last fix that is stored is this place. */
  const arrives = (metres: number) =>
    becomes(
      `${fixes}.then((all) => all.at(-1)?.lat)`,
      at(metres).latitude,
      `${metres} m is stored`,
    );
  /** Walks on from where a segment has begun, one position after the other. */
  const walk = async (from: number, to: number, more = {}) => {
    for (let metres = from + STEP; metres <= to; metres += STEP) {
      await place(metres, more);
      await arrives(metres);
      const a = at(metres - STEP);
      const b = at(metres);
      expected += WGS84.Inverse(a.latitude, a.longitude, b.latitude, b.longitude).s12 ?? NaN;
    }
  };
  const choose = (units: 'Kilometres' | 'Miles') =>
    page.evaluate(`[...document.querySelectorAll('[role=radio]')].findLast((radio) =>
      radio.textContent === '${units}').click()`);
  const profile = `!!document.querySelector('[role=img][aria-label^="Elevation profile over"]')`;
  let recorded = 0;
  let since = 0;
  const running = () => (since = Date.now());
  const rests = () => (recorded += Date.now() - since);

  /** The file of raw data against what the browser has stored. */
  const checkRaw = async () => {
    // Instead of a file in the folder for downloads.
    await page.evaluate(`(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = (blob) => {
        if (blob.type === 'application/json') blob.text().then((text) => (window.raw = text));
        return create(blob);
      };
      HTMLAnchorElement.prototype.click = function () { window.rawName = this.download; };
    })()`);
    await size(390, 844);
    await press('Download raw data');
    await becomes(says('accuracy, altitude and measured speed'), true, 'the content is shown');
    assert.equal(await page.evaluate('window.rawName'), undefined, 'nothing is downloaded yet');
    await look('web-test-raw');
    await press('Download file');
    await becomes('typeof window.raw', 'string', 'the raw data are downloaded');
    assert.match(String(await page.evaluate('window.rawName')), /^mkfa-[\d-]{15}\.json$/);
    const file = JSON.parse(String(await page.evaluate('window.raw')));
    const stored = (await page.evaluate(fixes)) as { speed?: number }[];
    assert.ok(stored.some(({ speed }) => speed === 1.4142135623730951));
    assert.deepEqual(file.fixes, stored, 'every stored fix with every field');
    const [recording] = (await page.evaluate(all('recording'))) as {
      startedAt: number;
      endedAt: number;
      segments: object[];
    }[];
    assert.ok(recording);
    assert.deepEqual(
      [file.startedAt, file.endedAt, file.segments],
      [
        recording.startedAt,
        recording.endedAt,
        recording.segments.map((segment) => ({ endedAt: null, ...segment })),
      ],
    );
    assert.deepEqual(
      file.segments.map(({ cause }: { cause: string }) => cause),
      ['START', 'RESUME', 'RESUME'],
    );
    assert.equal(file.system, await page.evaluate('navigator.userAgent'));
    assert.match(file.app.commit, /^[0-9a-f]{40}(-dirty)?$/, 'the build knows its commit');
  };

  /** The file that was opened, a kilometre straight on, is followed by another recording. */
  const checkFollowing = async () => {
    await size(390, 844);
    await press('Follow this route');
    await becomes(says('Route of 1.00 km'), true, 'the route is chosen');
    for (let tries = 0; (await look('web-test-follow-chosen', true)).position < 500; tries++) {
      assert.ok(tries < 40, 'the whole route is on the map before Start');
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await look('web-test-follow-chosen');
    await place(0);
    await press('Start');
    await arrives(0);
    await walk(0, 300);
    await becomes(says('0.70 km left'), true, 'the distance left');
    // Loaded again, as if the browser had ended.
    await load();
    await becomes(says('0.70 km left'), true, 'the route is still followed');
    await place(300);
    await press('Resume');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const both = await look('web-test-follow');
    assert.ok(
      both.route > 200 && both.position > 200,
      `both are on the map: ${JSON.stringify(both)}`,
    );

    // At a right angle away from it, at the same pace.
    const corner = at(300);
    for (let aside = STEP; aside <= 4 * STEP; aside += STEP) {
      const { lat2, lon2 } = WGS84.Direct(corner.latitude, corner.longitude, 150, aside);
      await page.evaluate(`sessionStorage.walkTime = ${began + ((300 + aside) / STEP) * STEP_MS}`);
      await page.send('Emulation.setGeolocationOverride', {
        ...{ latitude: lat2, longitude: lon2, accuracy: 5 },
      });
      await becomes(`${fixes}.then((all) => all.at(-1)?.lat)`, lat2, `${aside} m aside is stored`);
    }
    await becomes(says('200 m from the route'), true, 'off the route');
    await look('web-test-follow-away');
    await press('Stop following');
    await becomes(says('from the route'), false, 'one tap ends it');
    await press('Stop');
    await becomes(labels, ['Start', 'Recordings', 'Map'], 'stopped');
    await press('Recordings');
    await press('kilometres');
    await press('Delete recording');
    await press('Delete');
    await becomes(
      `${labels}.filter((label) => label.includes('kilometres')).length`,
      1,
      'the file is left',
    );
    await press('kilometres');
  };

  await size(390, 844);
  await allow('denied');
  await place(0);
  await load('');
  await becomes(labels, ['Where am I', 'Record', 'Recordings'], 'the map leads to the recorder');
  await press('Record');
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'the recorder');
  for (const text of [
    'only while the page is open',
    'Get the Android app',
    'private window',
    'sent nowhere',
  ]) {
    assert.equal(await page.evaluate(says(text)), true, `said before Start: ${text}`);
  }
  await look('web-test-recorder');

  // The examples are apart from the recordings.
  await press('Recordings');
  const empty = ['Back', 'Open GPX file', 'About mkfa', 'Show made-up examples'];
  await becomes(labels, empty, 'the history is empty');
  await becomes(
    `(({ width, height }) => [width, height])(
      document.querySelector('[data-testid=empty-recordings] svg').getBoundingClientRect())`,
    [240, 240],
    'the picture of the empty list',
  );
  await look('web-test-empty-recordings');

  // What the app is, without a connection.
  connected(false);
  await press('About mkfa');
  await becomes('location.hash', '#/about', 'the address names the screen');
  await becomes(labels, ['Back'], 'the list cannot be reached under it');
  const about = String(await page.evaluate('document.body.innerText'));
  assert.match(about, /Version \S+\nCommit [0-9a-f]{40}(-dirty)?\n/, 'it names the build');
  const chosen = `(() => {
    const line = [...document.querySelectorAll('#root *')].find((element) =>
      !element.childElementCount && element.textContent.startsWith('Version '));
    getSelection().selectAllChildren(line);
    const text = getSelection().toString();
    getSelection().removeAllRanges();
    return text;
  })()`;
  assert.match(String(await page.evaluate(chosen)), /Commit [0-9a-f]{40}/, 'it can be selected');
  const links = (await page.evaluate(`[...document.querySelectorAll('[role=link]')]
    .filter((link) => getComputedStyle(link).visibility === 'visible')
    .map(({ tagName, href, rel, target }) => ({ tagName, href, rel, target }))`)) as {
    tagName: string;
    href: string;
    rel: string;
    target: string;
  }[];
  assert.equal(links.length, 16, 'the credits, the terms and the links of the app');
  for (const { tagName, href, rel, target } of links) {
    assert.deepEqual([tagName, rel, target], ['A', 'noreferrer', '_blank'], href);
    assert.match(href, /^https:\/\/[^?#]+$/, 'nothing is added to the address');
  }
  const wide = 'document.documentElement.scrollWidth > innerWidth';
  await look('web-test-about');
  assert.equal(await page.evaluate(wide), false, 'it fits upright');
  await size(844, 390);
  await look('web-test-about-sideways');
  assert.equal(await page.evaluate(wide), false, 'it fits sideways');
  await size(390, 844);
  await press('Back');
  await becomes(labels, empty, 'back at the list');
  connected(true);
  await press('Show made-up examples');
  await becomes(`${labels}.length`, 4, 'the examples');
  assert.equal(await page.evaluate(says('Examples: these recordings are made up')), true);
  await press('1 hour 24 minutes');
  await becomes(profile, true, 'an example has its statistics and profile');
  await press('Back');
  await becomes(`${labels}.length`, 4, 'the examples again');
  await press('Back');
  await press('Back');
  await press('Record');
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'the recorder again');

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
  await becomes(labels, ['Pause', 'Stop', 'Recordings', 'Map'], 'it records');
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
  await becomes(`${labels}.includes('My position')`, true, 'moved by hand');
  await look('web-test-recorder-moved');
  await press('My position');
  await becomes(`${labels}.includes('My position')`, false, 'it follows again');

  // It goes on under the map, and the list leads back to it.
  await press('Map');
  await becomes(labels, ['Where am I', 'Record', 'Recordings'], 'back at the map');
  await walk(500, 600);
  await press('Recordings');
  await becomes(says('One recording is not finished'), true, 'the list mentions it');
  await press('Show it');
  await becomes(labels, ['Pause', 'Stop', 'Recordings', 'Map'], 'back at the recorder');

  // Another tab sees it and cannot disturb it.
  const other = await openPage('http://127.0.0.1:9222', `${url}#/record`);
  for (let tries = 0; !(await other.evaluate(says('Another tab or window'))); tries++) {
    assert.ok(tries < 40, 'another tab knows who records');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(await other.evaluate(`${labels}.join()`), 'Recordings,Map');
  await other.close();
  await page.send('Page.bringToFront');
  await becomes('document.visibilityState', 'visible', 'the first tab is in front again');

  await press('Pause');
  rests();
  await becomes(labels, ['Resume', 'Stop', 'Recordings', 'Map'], 'paused');
  await place(2000);
  await press('Resume');
  await arrives(2000);
  running();
  await walk(2000, 2300, { accuracy: 7.123456789012345, speed: 1.4142135623730951 });

  // Loaded again in the middle, as if the page had crashed: the time counts, the way does not.
  await load();
  await becomes(labels, ['Resume', 'Stop', 'Recordings', 'Map'], 'interrupted');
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
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'stopped');
  await look('web-test-recorder-stopped');
  await press('Recordings');
  await becomes(`${labels}.length`, 4, 'one recording, without examples');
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
  await becomes(
    labels,
    [
      'Back',
      'Follow this route',
      'Show as recorded',
      'Download as GPX',
      'Download raw data',
      'Delete recording',
    ],
    'the recording',
  );
  await becomes(profile, true, 'it has a profile without any altitude, by the ground');
  await choose('Miles');
  await becomes(says(`${(expected / 1609.344).toFixed(2)} mi`), true, 'its distance in miles');
  await choose('Kilometres');
  await becomes(says(distance), true, 'and in kilometres again');
  await size(1280, 800);
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await look('web-test-recorder-recording');
  await checkRaw();
  await press('Delete recording');
  await press('Delete');
  await becomes(`${fixes}.then((all) => all.length)`, 0, 'its fixes are gone too');

  // A file that is opened stays after a reload.
  const time = (s: number) => new Date(Date.UTC(2026, 4, 1, 12) + s * 1000).toISOString();
  const points = [0, 1000].map((metres, i) => {
    const { latitude, longitude } = at(metres);
    return `<trkpt lat="${latitude}" lon="${longitude}"><time>${time(i * 600)}</time></trkpt>`;
  });
  const gpx = `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test"><trk><trkseg>${points.join('')}</trkseg></trk></gpx>`;
  await press('Open GPX file');
  await page.evaluate(`(() => {
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(gpx)}], 'x.gpx'));
    const input = document.querySelector('input[type=file]');
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  await becomes(says('2 points, from'), true, 'the file is read');
  assert.equal(await page.evaluate(says('gone after a reload')), false);
  await press('Add to recordings');
  await becomes(
    labels,
    [
      'Back',
      'Follow this route',
      'Show as recorded',
      'Download as GPX',
      'Download raw data',
      'Delete recording',
    ],
    'it is added',
  );
  await load('#/recordings');
  await becomes(
    `!!document.body?.innerText.includes('1.00 km')`,
    true,
    'it is there after a reload',
  );
  await press('kilometres');
  await checkFollowing();
  await press('Delete recording');
  await press('Delete');
  await becomes(`${fixes}.then((all) => all.length)`, 0, 'it is deleted');

  // A browser with Apple's engine gives altitudes above sea level (ADR-1059).
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "Object.defineProperty(Navigator.prototype, 'vendor', { get: () => 'Apple Computer, Inc.' })",
  });
  await place(0, { altitude: 300, altitudeAccuracy: 4 });
  await load();
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'the recorder again');
  await look('web-test-recorder-wide');
  await press('Start');
  await arrives(0);
  await page.evaluate('new Promise((resolve) => setTimeout(resolve, 1000))');
  for (const metres of [50, 100, 150, 200]) {
    await place(metres, { altitude: 300, altitudeAccuracy: 4 });
    await arrives(metres);
  }
  const altitude = Number(await page.evaluate(`${fixes}.then((all) => all.at(-1).altitude)`));
  // The grid that ships with the app is off by up to a metre nearly everywhere (ADR-1036).
  assert.ok(Math.abs(altitude - (300 + GEOID_HEIGHT)) < 1, `above the ellipsoid: ${altitude}`);
  await press('Stop');
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'stopped');

  // Without a connection the statistics give back the height above sea level that the browser gave.
  connected(false);
  await press('Recordings');
  await becomes(`${labels}.length`, 4, 'the recording is in the list');
  await press('kilometres');
  await becomes(profile, true, 'a recording made here has a profile');
  for (const label of ['Lowest', 'Highest']) {
    await becomes(says(`${label}\n300 m`), true, `${label} is the height of the browser`);
  }
  await look('web-test-recorder-statistics');
  // By USGS 3DEP it is 26 m up from 369 to 396 m: 3dep.json, straight walk, its first 200 m.
  connected(true);
  await becomes(says('Height of the ground under the route'), true, 'then by the ground', 70);
  const number = async (label: string) =>
    Number(
      new RegExp(`${label}\\n(\\d+) m`).exec(
        String(await page.evaluate('document.body.innerText')),
      )?.[1],
    );
  for (const [label, metres] of [
    ['Climb', 26],
    ['Lowest', 369],
    ['Highest', 396],
  ] as const) {
    const shown = await number(label);
    assert.ok(Math.abs(shown - metres) <= 4, `${label}: ${shown} m, by 3DEP ${metres} m`);
  }
  await look('web-test-recorder-ground');

  // Whose land it is, only once that has been switched on.
  assert.equal(asked.length, askedBefore, 'recording sends no position');
  await press('Back');
  await press('Back');
  await size(390, 844);
  const bluff = (north: number, accuracy: number) => {
    const { lat2, lon2 } = WGS84.Direct(BLUFF.lat, BLUFF.lon, 0, north);
    return page.send('Emulation.setGeolocationOverride', {
      latitude: lat2,
      longitude: lon2,
      accuracy,
    });
  };
  const flip = () => page.evaluate(`document.querySelector('[role=switch]').click()`);
  await bluff(0, 5);
  await load();
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'the recorder once more');
  await flip();
  await becomes(says('your position is sent now and then'), true, 'it says what is sent');
  await look('web-test-parcel-explained');
  await press('Show owners');
  await load();
  await becomes(says('Shows whose land you are on.'), true, 'the choice is remembered');
  assert.equal(asked.length, askedBefore, 'nothing is sent before Start');
  await press('Start');
  await becomes(says('WIS DEPT NATL RESOURCES, boundary in 20 m'), true, 'the owner');
  const once = asked.length;
  for (let tries = 0; (await look('web-test-parcel-here', true)).parcel < 100; tries++) {
    assert.ok(tries < 40, 'the parcel is on the map');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await look('web-test-parcel-here');
  await bluff(50, 5);
  await becomes(says('WIS DEPT NATL RESOURCES, boundary in 70 m'), true, 'further from it');
  await bluff(51, 80);
  await becomes(says('at or near the boundary: the position is known to 80 m'), true, 'too rough');
  await new Promise((resolve) => setTimeout(resolve, 3000));
  assert.equal(asked.length, once, 'one parcel is asked about once');
  await flip();
  await becomes(says('WIS DEPT NATL RESOURCES'), false, 'switched off');
  await press('Stop');
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'stopped');

  // The map comes back while recording: the route still lies over the outline. It goes north over
  // the southern boundary, from 50 m outside to 81 m inside.
  connected(false);
  const north = [-76.5, -40, -5, 25, 55] as const;
  await bluff(north[0], 5);
  await load();
  await becomes(labels, ['Start', 'Recordings', 'Map'], 'the recorder without a map');
  await press('Start');
  for (const [i, metres] of north.entries()) {
    await page.evaluate(`sessionStorage.walkTime = ${began + i * STEP_MS}`);
    await bluff(metres, 5);
    const { lat2 } = WGS84.Direct(BLUFF.lat, BLUFF.lon, 0, metres);
    await becomes(`${fixes}.then((all) => all.at(-1)?.lat)`, lat2, `${metres} m is stored`);
  }
  await becomes(says('The map is not available.'), true, 'there is no map');
  connected(true);
  await flip();
  await press('Show owners');
  await becomes(says('WIS DEPT NATL RESOURCES, boundary in 80 m'), true, 'the owner is known');
  // 76 pixels at 1.74 m a pixel, 22 of them under symbols, and 5 wide. Under the parcel the line
  // has another colour, and 13 by 5 pixels are left outside.
  for (let tries = 0; ; tries++) {
    const seen = await look('web-test-over-outline', true);
    if (seen.land > 10_000 && seen.parcel > 100 && seen.route > 150 && seen.position > 60) break;
    assert.ok(tries < 160, `the route lies over the outline: ${JSON.stringify(seen)}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await press('Stop');
}
