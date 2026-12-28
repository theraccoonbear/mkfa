/**
 * Records what the live services answer at the landmarks. Run by hand, never by a test:
 *   MKFA_DEV_NET=1 scripts/dev.sh node server/test/land/record.ts [SOURCE_ID...]
 */
import { writeFile } from 'node:fs/promises';
import { minnesotaParcels, minnesotaStatewideParcels, wisconsinParcels } from '@mkfa/core/land';
import { LAND_SOURCES, landFetch } from '../../src/land/sources.ts';
import { LANDMARKS, PLACES } from './landmarks.ts';
import type { Recording } from './replay.ts';

/** Of a layer's description, only what the adapters read: the rest is 100 kB of styling. */
function shorten(answer: Record<string, unknown>): Record<string, unknown> {
  if ('features' in answer) return answer;
  const { name, copyrightText, editingInfo } = answer;
  return { name, copyrightText, editingInfo };
}

/** Those that can be asked for outlines. */
const PARCELS = {
  'wi-parcels': wisconsinParcels,
  'mn-metro-parcels': minnesotaParcels,
  'mn-statewide-parcels': minnesotaStatewideParcels,
};

const wanted = process.argv.slice(2);
for (const [id, places] of Object.entries(PLACES)) {
  if (wanted.length > 0 && !wanted.includes(id)) continue;
  const recordings: Recording[] = [];
  const recorder: typeof fetch = async (input, init) => {
    const response = await landFetch(input, init);
    const answer = (await response.clone().json()) as Record<string, unknown>;
    recordings.push({ url: String(input), form: String(init?.body), response: shorten(answer) });
    return response;
  };
  const source = LAND_SOURCES[id]?.(recorder);
  for (const place of places) {
    const answer = await source?.lookup(LANDMARKS[place], AbortSignal.timeout(30_000));
    console.log(id, place, JSON.stringify(answer?.records));
  }
  const parcels = PARCELS[id as keyof typeof PARCELS]?.(recorder, { outlines: true });
  if (parcels) {
    const plain = recordings.length;
    for (const place of places) {
      await parcels.lookup(LANDMARKS[place], AbortSignal.timeout(30_000));
    }
    // The same as GeoJSON, in which the service itself sorts the rings into parts and holes.
    for (const { url, form } of recordings.slice(plain)) {
      if (!form.includes('returnGeometry=true')) continue;
      await recorder(url, {
        method: 'POST',
        body: new URLSearchParams(form.replace('f=json', 'f=geojson')),
      });
    }
  }
  const text = recordings.map((recording) => JSON.stringify(recording)).join(',\n');
  await writeFile(new URL(`recordings/${id}.json`, import.meta.url), `[\n${text}\n]\n`);
}
