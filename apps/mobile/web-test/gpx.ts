/** The part of page.ts that shares and opens GPX files. Begins and ends on the list. */
import assert from 'node:assert/strict';
import geodesic from 'geographiclib-geodesic';
import { readGpx } from '@mkfa/core';
import type { Page } from './browser.ts';

interface Tools {
  readonly page: Page;
  readonly press: (label: string) => Promise<unknown>;
  readonly becomes: (expression: string, expected: unknown, what: string) => Promise<void>;
  /** Takes a screenshot and counts the pixels of the route and of the colours of its ends in it. */
  readonly look: (
    name: string,
    mapOnly?: boolean,
  ) => Promise<{ readonly route: number; readonly start: number; readonly parcel: number }>;
}

const START = Date.UTC(2026, 4, 1, 12);
const STEP = 1.5;

/**
 * A straight walk of 1.5 m/s in Devil's Lake State Park, one point a second: computed, not
 * recorded. `aside` moves a point by so many metres to the south-east, and `along` says how many
 * metres from the start it is.
 */
function walk(
  points: number,
  aside: (i: number) => number = () => 0,
  along = (i: number) => i * STEP,
): string {
  const lines = Array.from({ length: points }, (_, i) => {
    const way = geodesic.Geodesic.WGS84.Direct(43.418, -89.745, 60, along(i));
    if (way.lat2 === undefined || way.lon2 === undefined) throw new Error('no point');
    const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(way.lat2, way.lon2, 150, aside(i));
    const time = new Date(START + i * 1000).toISOString();
    return `<trkpt lat="${lat2}" lon="${lon2}"><ele>${(290 + (i % 60) / 4).toFixed(2)}</ele><time>${time}</time></trkpt>`;
  });
  return `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test"><trk><name>Secret place</name><trkseg>${lines.join('\n')}</trkseg></trk></gpx>`;
}

export async function checkGpx({ page, press, becomes, look }: Tools): Promise<void> {
  const text = (part: string) => `document.body.innerText.includes(${JSON.stringify(part)})`;
  const size = (width: number, height: number) =>
    page.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  /** Until the map, which comes after the numbers, has drawn the route. */
  const drawn = async (name: string) => {
    for (let tries = 0; (await look(name)).route < 300; tries++) {
      assert.ok(tries < 40, `the route is on the map: ${name}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
  /** Until the ends of the route are marked: 97 px² of raspberry, 189 px² of almost black. */
  const marked = async (name: string) => {
    for (let tries = 0; ; tries++) {
      const { start, parcel } = await look(name, true);
      if (start > 40 && parcel > 100) return;
      assert.ok(tries < 40, `the ends are marked: ${JSON.stringify({ start, parcel })}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
  const both = async (name: string) => {
    await size(390, 844);
    await drawn(`web-test-${name}-portrait`);
    await size(844, 390);
    await drawn(`web-test-${name}-landscape`);
    await size(800, 600);
  };
  /** Gives the page a file as the dialog of the browser would. */
  const choose = async (content: string) => {
    await press('Open GPX file');
    await page.evaluate(`(() => {
      const input = document.querySelector('input[type=file]');
      const files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(content)}], 'x.gpx'));
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
    })()`);
  };

  // Instead of a file in the folder for downloads.
  await page.evaluate(`(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      if (blob.type === 'application/gpx+xml') blob.text().then((text) => (window.downloaded = text));
      return create(blob);
    };
    HTMLAnchorElement.prototype.click = function () { window.downloadName = this.download; };
  })()`);
  await press('1 hour 24 minutes');
  await press('Download as GPX');
  await becomes(text('The file will contain:'), true, 'the content is shown before the download');
  assert.equal(await page.evaluate('window.downloadName'), undefined, 'nothing is downloaded yet');
  await both('share');
  await press('Download file');
  await becomes('typeof window.downloaded', 'string', 'the file is downloaded');
  assert.match(String(await page.evaluate('window.downloadName')), /^mkfa-2026-09-12-0805\.gpx$/);
  const file = String(await page.evaluate('window.downloaded'));
  const points = readGpx(file).tracks.flatMap(({ segments }) => segments.flat());
  assert.ok(points.length > 1000, 'the file has the points of the example');
  await press('Back');

  const kilometres = `(document.body.innerText.match(/[\\d.]+ km/) ?? [''])[0]`;
  await choose(file);
  await becomes(text(`${points.length} points, from`), true, 'the downloaded file can be opened');
  assert.equal(await page.evaluate(text('stays in this browser and is not sent')), true);
  const distance = await page.evaluate(kilometres);
  await press('Add to recordings');
  await becomes(kilometres, distance, 'the added recording is shown');
  await press('Delete recording');
  await press('Delete');

  // A receiver that is 300 m off for 12 points, and then slides away and comes back at once.
  const flaw = (i: number) =>
    i >= 300 && i < 312 ? 300 : i >= 600 && i < 620 ? (i - 599) * 20 : 0;
  const bad = walk(900, flaw);
  await choose(bad);
  const real = `${((899 * STEP) / 1000).toFixed(2)} km`;
  await becomes(kilometres, real, 'the length of the walk without the errors');
  await press('Add to recordings');
  await becomes(text('32 of 900 points corrected'), true, 'it says how many are corrected');
  // The worst leg is the way back of the slide: 400 m to the side and one step on, in 1 s. By
  // 4 * (v - v0) / T that needs 162.5 g. The ways out and back add up to 1.37 km.
  for (const part of [
    '400 m in 1 second: 1,440 km/h',
    'at least 162 g',
    '32 impossible points, and 1.4 km',
  ])
    await becomes(text(part), true, `the card of the clean-up says: ${part}`);
  await both('judged');
  await marked('web-test-judged-ends');
  const toggle = () => page.evaluate(`document.querySelector('[role=switch]').click()`);
  await toggle();
  await becomes(text('left out, ◆'), true, 'it says what was done with them');
  assert.equal(await page.evaluate(kilometres), real, 'the numbers stay');
  await both('received');
  await toggle();
  await press('Download as GPX');
  await becomes(text('900 points as received, not corrected'), true, 'the file is not corrected');
  await page.evaluate('delete window.downloaded');
  await press('Download file');
  await becomes('typeof window.downloaded', 'string', 'the file is downloaded');
  const places = (content: string) =>
    readGpx(content).tracks.flatMap(({ segments }) =>
      segments.flat().map(({ lat, lon, time }) => [lat, lon, time]),
    );
  assert.deepEqual(places(String(await page.evaluate('window.downloaded'))), places(bad));
  await press('Delete recording');
  await press('Delete');

  // 20 minutes on foot, then 15 minutes at 20 m/s.
  const home = walk(
    2100,
    () => 0,
    (i) => i * STEP + Math.max(0, i - 1199) * (20 - STEP),
  );
  await choose(home);
  await becomes(text('Not on foot: 1'), true, 'the ride is named before the file is added');
  const onFoot = await page.evaluate(kilometres);
  await press('Add to recordings');
  await becomes(text('Delete recording'), true, 'the recording is open');
  await becomes(kilometres, onFoot, 'its numbers are those of the preview');
  await becomes(text('Not on foot: 1'), true, 'the ride has a line of its own');
  await becomes(text('is not in the numbers on foot'), true, 'and a card says so');
  await becomes(`document.querySelector('canvas') !== null`, true, 'there is a map');
  // Its dark edges: the symbols at the ends have 189 px² of that colour.
  for (let tries = 0; ; tries++) {
    const { parcel } = await look('web-test-ride', true);
    if (parcel > 500) break;
    assert.ok(tries < 40, `the ride is on the map: ${parcel}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await press('Delete recording');
  await press('Delete');

  for (const count of [14_400, 100_000]) {
    const large = walk(count);
    const before = Date.now();
    await choose(large);
    await becomes(kilometres, `${(((count - 1) * STEP) / 1000).toFixed(2)} km`, 'a long walk');
    console.log(`${count} points, ${large.length} bytes: ${Date.now() - before} ms in the browser`);
    assert.equal(await page.evaluate(text('Secret')), false, 'the name in the file is not shown');
    if (count === 14_400) await both('import');
    await press('Cancel');
  }

  await choose('<gpx xmlns="http://www.topografix.com/GPX/1/1"><rte/></gpx>');
  await becomes(text('no recorded track'), true, 'a file without a track is explained');
  await look('web-test-refused');
  await press('Close');
}
