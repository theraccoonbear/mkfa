/** The part of page.ts that looks at the first screen: the map and the lookups in PAD-US. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LANDMARKS } from '../../../server/test/land/landmarks.ts';
import type { Recording } from '../../../server/test/land/replay.ts';
import type { Page } from './browser.ts';

const recordings: Recording[] = JSON.parse(
  await readFile(
    new URL('../../../server/test/land/recordings/pad-us.json', import.meta.url),
    'utf8',
  ),
);
export const LAND_SERVICE = 'https://services.arcgis.com/';

const pointOf = (form: string) => {
  const geometry = new URLSearchParams(form).get('geometry');
  return geometry === null ? undefined : (JSON.parse(geometry) as { x: number; y: number });
};

/** What the service answered at the landmark nearby, or undefined for a request it was never sent. */
export function answerLand(url: string, form: string): unknown {
  const point = pointOf(form);
  return recordings.find((recorded) => {
    if (recorded.url !== url) return false;
    const at = pointOf(recorded.form);
    if (!point || !at) return !point && !at && recorded.form === form;
    return Math.hypot(point.x - at.x, point.y - at.y) < 0.001;
  })?.response;
}

interface Tools {
  readonly page: Page;
  readonly press: (label: string) => Promise<unknown>;
  readonly becomes: (expression: string, expected: unknown, what: string) => Promise<void>;
  /** Takes a screenshot and counts the pixels per colour. */
  readonly look: (name: string) => Promise<{
    readonly land: number;
    readonly plain: number;
    readonly route: number;
    readonly position: number;
  }>;
  readonly labels: string;
  /** The form of every request to the land service. */
  readonly asked: readonly string[];
  readonly open: (state: 'nothing' | 'everything') => Promise<void>;
  /** Lets requests through again without opening the page anew. */
  readonly restore: () => void;
}

export async function checkLand(tools: Tools): Promise<void> {
  const { page, press, becomes, look, labels, asked, open, restore } = tools;
  const text = (part: string) => `document.body.innerText.includes(${JSON.stringify(part)})`;
  const shows = (part: string) => becomes(text(part), true, `the page says "${part}"`);
  const size = (width: number, height: number) =>
    page.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  const until = async (colour: 'land' | 'plain' | 'position', pixels: number, name: string) => {
    for (let tries = 0; ; tries++) {
      const seen = await look(name);
      if (seen[colour] > pixels) return seen;
      assert.ok(tries < 60, `${name} shows ${colour}: ${JSON.stringify(seen)}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
  const permission = (setting: 'granted' | 'denied') =>
    page.send('Browser.setPermission', { permission: { name: 'geolocation' }, setting });
  const tapMiddle = async (clicks = 1) => {
    const [x, y] = (await page.evaluate(`(() => {
      const { x, y, width, height } = document.querySelector('canvas').getBoundingClientRect();
      return [x + width / 2, y + height / 2];
    })()`)) as [number, number];
    for (let clickCount = 1; clickCount <= clicks; clickCount++) {
      const mouse = { x, y, button: 'left', clickCount };
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse });
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse });
    }
  };
  /** Opens the page as if `place` had been looked at last. */
  const openAt = async (place: { lat: number; lon: number }, state: 'nothing' | 'everything') => {
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: stored });
    const view = JSON.stringify({ ...place, zoom: 13 });
    const source = `if (location.protocol === 'http:') localStorage.setItem('mkfa.last-place', ${JSON.stringify(view)})`;
    ({ identifier: stored } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source }));
    await open(state);
  };
  let { identifier: stored } = await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{
      const ask = navigator.geolocation?.getCurrentPosition;
      window.positionsAsked = 0;
      if (ask) navigator.geolocation.getCurrentPosition = function (...args) {
        window.positionsAsked++;
        return ask.apply(this, args);
      };
    }`,
  });

  // The first visit.
  await size(390, 844);
  await open('nothing');
  const first = await until('land', 100_000, 'web-test-first-phone');
  assert.equal(first.route, 0, 'no made-up route on the first screen');
  await becomes(labels, ['Where am I', 'Recordings'], 'the buttons of the first screen');
  assert.equal(await page.evaluate('window.positionsAsked'), 0, 'no position is asked for on load');
  assert.deepEqual(asked, [], 'nothing is looked up on load');

  // Refused, not available, found.
  await permission('denied');
  await press('Where am I');
  await shows('location is not allowed for this page, or is switched off');
  await permission('granted');
  await page.send('Emulation.setGeolocationOverride', {});
  await press('Where am I');
  await shows('cannot tell its position at the moment');
  assert.deepEqual(asked, [], 'without a position nothing is looked up');
  const { lat, lon } = LANDMARKS.devilsLake;
  const here = { latitude: lat, longitude: lon, accuracy: 300 };
  await page.send('Emulation.setGeolocationOverride', here);
  await press('Where am I');
  await shows('Public land, according to PAD-US.');
  for (const part of [
    'Position known only to about 300 m',
    'Devils Lake State Park-Iansr',
    'Manager: State Department of Natural Resources (State)',
    'Owner type: State',
    'Public access: Open Access',
    'Boundaries are approximate',
    'data of 2025-06-04',
    'U.S. Geological Survey',
  ]) {
    await shows(part);
  }
  await until('position', 100, 'web-test-position-phone');
  assert.equal(asked.length, 2, 'one lookup asks for the layer and for the place');
  assert.deepEqual(pointOf(asked.find((form) => pointOf(form)) ?? ''), { x: lon, y: lat });
  const kept = String(await page.evaluate("localStorage.getItem('mkfa.last-place')"));
  assert.match(
    kept,
    /^\{"lat":43\.42,"lon":-89\.7[45],"zoom":1[0-3](\.\d+)?\}$/,
    'only the area is kept',
  );
  await size(1280, 800);
  await until('position', 100, 'web-test-position-desktop');

  // The last place looked at, and a place without an entry.
  await openAt(LANDMARKS.capitol, 'nothing');
  await until('land', 300_000, 'web-test-last-place');
  await tapMiddle();
  await shows('Unknown: PAD-US has no entry for this place.');
  assert.equal(await page.evaluate(text('Public land,')), false);
  await until('land', 300_000, 'web-test-unknown');

  // By keyboard, where two areas overlap.
  await openAt(LANDMARKS.maroonBells, 'nothing');
  await until('land', 300_000, 'web-test-keyboard');
  const before = asked.length;
  await tapMiddle(2);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(asked.length, before, 'a double click zooms and asks nothing');
  await openAt(LANDMARKS.maroonBells, 'nothing');
  await until('land', 300_000, 'web-test-keyboard');
  await page.evaluate("document.querySelector('canvas').focus()");
  for (const type of ['keyDown', 'keyUp']) {
    await page.send('Input.dispatchKeyEvent', {
      type,
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    });
  }
  await shows('Maroon Bells-Snowmass Wilderness');
  await shows('White River National Forest');
  await shows('Designation: a status given to an area. Land inside it can be private.');
  await until('land', 300_000, 'web-test-keyboard');

  // Without a network, which comes back.
  await size(390, 844);
  await openAt(LANDMARKS.devilsLake, 'everything');
  await until('plain', 100_000, 'web-test-land-offline');
  await shows('The map is not available.');
  await tapMiddle();
  await shows('The lookup failed, so there is no answer for this place.');
  assert.equal(await page.evaluate(text('Unknown')), false, 'a failure is not "unknown"');
  await look('web-test-land-offline');
  restore();
  await press('Try again');
  await shows('Public land, according to PAD-US.');
  await until('land', 100_000, 'web-test-land-back');

  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: stored });
  await size(800, 600);
}
