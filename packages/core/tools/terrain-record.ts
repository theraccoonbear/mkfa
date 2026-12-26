/**
 * Records terrain tiles, and what the USGS elevation service (3DEP) says for the same ground, in
 * test/fixtures/terrain (ADR-1110). Run by hand, never by a test:
 *
 *   MKFA_DEV_NET=1 scripts/dev.sh node packages/core/tools/terrain-record.ts
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { along, GROUND_PATHS, heightsFile, SPACING, TILE_NAMES, tileFile } from '../test/ground.ts';

const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const SURVEY =
  'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples';
/** The service gives no more samples at once. */
const MOST = 1000;

async function ask(url: string, body?: URLSearchParams): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {
        ...(body && { method: 'POST', body }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      if (attempt === 5) throw error;
      console.error(`${String(error)}; trying again`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
    }
  }
}

await mkdir(new URL('.', heightsFile), { recursive: true });
for (const name of TILE_NAMES) {
  const response = await ask(`${TILES}/${name}.png`);
  await writeFile(tileFile(name), new Uint8Array(await response.arrayBuffer()));
}

interface Samples {
  readonly samples?: readonly { locationId: number; value: string; resolution: number }[];
}
const resolutions = new Set<number>();
const lines: string[] = [];
for (const path of GROUND_PATHS) {
  const places = along(path, SPACING);
  const heights: number[] = [];
  for (let from = 0; from < places.length; from += MOST) {
    const points = places.slice(from, from + MOST).map(({ lat, lon }) => [lon, lat]);
    const response = await ask(
      SURVEY,
      new URLSearchParams({
        f: 'json',
        geometry: JSON.stringify({ points, spatialReference: { wkid: 4326 } }),
        geometryType: 'esriGeometryMultipoint',
        interpolation: 'RSP_BilinearInterpolation',
        returnFirstValueOnly: 'true',
      }),
    );
    const { samples = [] } = (await response.json()) as Samples;
    if (samples.length !== points.length) throw new Error(`${path.name}: samples are missing`);
    for (const { locationId, value, resolution } of samples) {
      heights[from + locationId] = Number(Number(value).toFixed(2));
      resolutions.add(resolution);
    }
  }
  if (!heights.every(Number.isFinite)) throw new Error(`${path.name}: heights are missing`);
  lines.push(`${JSON.stringify(path.name)}: ${JSON.stringify(heights)}`);
  console.log(path.name, heights.length);
}
await writeFile(heightsFile, `{\n${lines.join(',\n')}\n}\n`);
console.log('resolutions of the elevation model:', [...resolutions]);
