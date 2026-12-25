/** The part of page.ts that looks at the first screen: the map and the lookups of a place. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LANDMARKS } from '../../../server/test/land/landmarks.ts';
import type { Recording } from '../../../server/test/land/replay.ts';
import type { Page } from './browser.ts';

const recorded = async (id: string): Promise<Recording[]> =>
  JSON.parse(
    await readFile(
      new URL(`../../../server/test/land/recordings/${id}.json`, import.meta.url),
      'utf8',
    ),
  );
const recordings = (
  await Promise.all(['pad-us', 'wi-parcels', 'mn-metro-parcels'].map(recorded))
).flat();
export const LAND_SERVICES = [
  'https://services.arcgis.com/',
  'https://services3.arcgis.com/',
  'https://arcgis.metc.state.mn.us/',
];

/** A place where the services answer as at the Capitol, but with a made-up private owner. */
const MADE_UP = { lat: 43.2, lon: -89.6 };
const isMadeUp = ({ x, y }: { x: number; y: number }) =>
  Math.hypot(x - MADE_UP.lon, y - MADE_UP.lat) < 0.001;

/** Moved with the owner, so that the outline is around the made-up place. */
const moved = (_: string, lon: string, lat: string) =>
  `[${Number(lon) + MADE_UP.lon - LANDMARKS.capitol.lon},${Number(lat) + MADE_UP.lat - LANDMARKS.capitol.lat}]`;

/** What is asked for apart from the point: the attributes alone, or outlines too. */
const kindOf = (form: string) => {
  const asked = new URLSearchParams(form);
  return `${asked.get('f')} ${asked.get('returnGeometry')}`;
};

const pointOf = (form: string) => {
  const geometry = new URLSearchParams(form).get('geometry');
  return geometry === null ? undefined : (JSON.parse(geometry) as { x: number; y: number });
};

/** What the service answered at the landmark nearby, or undefined for a request it was never sent. */
export function answerLand(url: string, form: string): unknown {
  const asked = pointOf(form);
  const madeUp = asked !== undefined && isMadeUp(asked);
  const point = madeUp ? { x: LANDMARKS.capitol.lon, y: LANDMARKS.capitol.lat } : asked;
  const response = recordings.find((recorded) => {
    if (recorded.url !== url || kindOf(recorded.form) !== kindOf(form)) return false;
    const at = pointOf(recorded.form);
    if (!point || !at) return !point && !at && recorded.form === form;
    return Math.hypot(point.x - at.x, point.y - at.y) < 0.001;
  })?.response;
  if (!madeUp) return response;
  return JSON.parse(
    JSON.stringify(response)
      .replace('STATE OF WISCONSIN', 'EXAMPLE OWNER')
      .replace(/\[(-[\d.]+),([\d.]+)\]/g, moved),
  );
}

interface Tools {
  readonly page: Page;
  readonly press: (label: string) => Promise<unknown>;
  readonly becomes: (expression: string, expected: unknown, what: string) => Promise<void>;
  /** Takes a screenshot and counts the pixels per colour. */
  readonly look: (
    name: string,
    mapOnly?: boolean,
  ) => Promise<{
    readonly land: number;
    readonly plain: number;
    readonly route: number;
    readonly position: number;
    readonly parcel: number;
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
  const until = async (
    colour: 'land' | 'plain' | 'position' | 'parcel',
    pixels: number,
    name: string,
  ) => {
    for (let tries = 0; ; tries++) {
      const seen = await look(name);
      if (seen[colour] > pixels) return seen;
      assert.ok(tries < 60, `${name} shows ${colour}: ${JSON.stringify(seen)}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
  /** Until the outline of a parcel is on the map; the texts beside it have its colour too. */
  const outlined = async () => {
    for (let tries = 0; (await look('web-test-map', true)).parcel < 100; tries++) {
      assert.ok(tries < 60, 'the outline of the parcel is on the map');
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
  assert.equal((await look('web-test-map', true)).parcel, 0, 'no parcel yet');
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
  await shows('Public land, according to PAD-US and the county parcel data.');
  for (const part of [
    'Owner: WIS DEPT NATL RESOURCES',
    'Parcel number: 002-0563-00000',
    'County: SAUK',
    'Entry of: 2026-02-20',
    'Source: Wisconsin Statewide Parcels, data of 2026-12-23',
    'Wisconsin Land Information Program',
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
  await outlined();
  assert.equal(asked.length, 4, 'one lookup asks each source for the layer and for the place');
  assert.deepEqual(pointOf(asked.find((form) => pointOf(form)) ?? ''), { x: lon, y: lat });
  const kept = String(await page.evaluate("localStorage.getItem('mkfa.last-place')"));
  assert.match(
    kept,
    /^\{"lat":43\.42,"lon":-89\.7[45],"zoom":1[0-3](\.\d+)?\}$/,
    'only the area is kept',
  );
  await size(1280, 800);
  await until('position', 100, 'web-test-position-desktop');

  // The last place looked at, where only the parcel data has an entry, in both states.
  await openAt(LANDMARKS.capitol, 'nothing');
  await until('land', 300_000, 'web-test-last-place');
  await tapMiddle();
  await shows('Public land, according to the county parcel data.');
  await shows('Owner: STATE OF WISCONSIN');
  await outlined();
  await look('web-test-outline');
  await openAt(LANDMARKS.minnesotaCapitol, 'nothing');
  await until('land', 300_000, 'web-test-minnesota');
  await tapMiddle();
  await shows('Public land, according to the county parcel data.');
  for (const part of ['Owner: STATE OF MN PM', 'County: Ramsey', 'Dakota County disclaimer']) {
    await shows(part);
  }
  await until('land', 300_000, 'web-test-minnesota');

  // A private owner, and a place without an entry.
  await openAt(MADE_UP, 'nothing');
  await until('land', 300_000, 'web-test-owner');
  await tapMiddle();
  await shows('Owned by EXAMPLE OWNER, according to the county parcel data.');
  assert.equal(await page.evaluate(text('Public land,')), false);
  await until('land', 300_000, 'web-test-owner');
  await openAt(LANDMARKS.lakeHarriet, 'nothing');
  await until('land', 300_000, 'web-test-unknown');
  await tapMiddle();
  await shows('Unknown: the county parcel data and PAD-US have no entry for this place.');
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
  await shows('Public land, according to PAD-US and the county parcel data.');
  await until('land', 100_000, 'web-test-land-back');
  await outlined();

  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: stored });
  await size(800, 600);
}
