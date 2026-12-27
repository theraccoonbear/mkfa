/** What stand-ins for the land services answer, in the tests of all platforms: what was recorded. */
import { readFile } from 'node:fs/promises';
import { LANDMARKS } from '../../../server/test/land/landmarks.ts';
import type { Recording } from '../../../server/test/land/replay.ts';

const recorded = async (id: string): Promise<Recording[]> =>
  JSON.parse(
    await readFile(
      new URL(`../../../server/test/land/recordings/${id}.json`, import.meta.url),
      'utf8',
    ),
  );
const recordings = (
  await Promise.all(
    ['pad-us', 'wi-parcels', 'mn-metro-parcels', 'mn-statewide-parcels'].map(recorded),
  )
).flat();
export const LAND_SERVICES = [
  'https://services.arcgis.com/',
  'https://services3.arcgis.com/',
  'https://arcgis.metc.state.mn.us/',
  'https://enterprise.gisdata.mn.gov/',
];

/** A place where the services answer as at the Capitol, but with a made-up private owner. */
export const MADE_UP = { lat: 43.2, lon: -89.6 };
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

export const pointOf = (form: string) => {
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
