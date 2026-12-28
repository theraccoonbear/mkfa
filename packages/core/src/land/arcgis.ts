import type { LatLon } from '../latlon.ts';
import { SafeError } from '../safe-error.ts';
import { ExpiringCache } from './expiring-cache.ts';
import { dayOf } from './fields.ts';
import { toOutline, type Outline } from './outline.ts';

/** Room for the largest pages seen (105 kB) and for a building with hundreds of parcels. */
const MAX_BYTES = 512 * 1024;
const MAX_ATTRIBUTION = 1000;
const INFO_MS = 60 * 60 * 1000;
/**
 * WGS 84, which the service generalises by at most 0.00001 degrees: 1.1 m from north to south,
 * less from east to west. Rounding to six places adds 0.06 m. Parameters of
 * https://developers.arcgis.com/rest/services-reference/enterprise/query-feature-service-layer/
 */
const OUTLINE = {
  returnGeometry: 'true',
  outSR: '4326',
  geometryPrecision: '6',
  maxAllowableOffset: '0.00001',
};

export type Attributes = Readonly<Record<string, unknown>>;

/** A record of a layer; `outline` only when it was asked for and could be had. */
export interface Feature {
  readonly attributes: Attributes;
  readonly outline: Outline | undefined;
}

export interface LayerInfo {
  /** Day of the last change of the data, YYYY-MM-DD. */
  readonly date: string;
  readonly attribution: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Read-only client for one layer of an ArcGIS feature service. */
export class ArcgisLayer {
  readonly #url: string;
  readonly #fetch: typeof fetch;
  readonly #info = new ExpiringCache<LayerInfo>(INFO_MS, 1);
  readonly #latest = new ExpiringCache<string>(INFO_MS, 1);
  readonly #rows = new ExpiringCache<Attributes[]>(INFO_MS, 1);

  constructor(url: string, fetcher: typeof fetch) {
    this.#url = url;
    this.#fetch = fetcher;
  }

  info(signal: AbortSignal): Promise<LayerInfo> {
    return this.#info.get('', () => this.#askInfo(signal));
  }

  async #askInfo(signal: AbortSignal): Promise<LayerInfo> {
    const { copyrightText, editingInfo } = await this.#request('', { f: 'json' }, signal);
    const edited = isObject(editingInfo) ? editingInfo.dataLastEditDate : undefined;
    const date = dayOf(edited);
    if (date === undefined) throw new SafeError('source gives no date');
    const attribution = typeof copyrightText === 'string' ? copyrightText.trim() : '';
    if (attribution === '' || attribution.length > MAX_ATTRIBUTION) {
      throw new SafeError('source gives no usable attribution');
    }
    return { date, attribution };
  }

  /** The newest day in a date field, YYYY-MM-DD, for layers whose description gives no date. */
  latest(field: string, signal: AbortSignal): Promise<string> {
    return this.#latest.get(field, () => this.#askLatest(field, signal));
  }

  async #askLatest(field: string, signal: AbortSignal): Promise<string> {
    const statistic = {
      statisticType: 'max',
      onStatisticField: field,
      outStatisticFieldName: 'latest',
    };
    const { features } = await this.#request(
      '/query',
      { f: 'json', where: '1=1', outStatistics: JSON.stringify([statistic]) },
      signal,
    );
    const [first] = Array.isArray(features) ? (features as unknown[]) : [];
    const attributes = isObject(first) ? first.attributes : undefined;
    const day = isObject(attributes) ? dayOf(attributes.latest) : undefined;
    if (day === undefined) throw new SafeError('source gives no date');
    return day;
  }

  /** Every record of a small layer, without shapes, such as one row per county; kept for an hour. */
  rows(fields: readonly string[], signal: AbortSignal): Promise<Attributes[]> {
    return this.#rows.get(fields.join(','), async () => {
      const answer = await this.#request(
        '/query',
        { f: 'json', where: '1=1', outFields: fields.join(','), returnGeometry: 'false' },
        signal,
      );
      return features(answer, fields).map(({ attributes }) => attributes);
    });
  }

  /**
   * Every feature that covers the point, with coded values spelled out. When the service refuses
   * the outlines or they are too large, the features come without them.
   */
  async at(
    point: LatLon,
    fields: readonly string[],
    signal: AbortSignal,
    outlines = false,
  ): Promise<Feature[]> {
    if (outlines) {
      try {
        return await this.#askAt(point, fields, signal, OUTLINE);
      } catch (err) {
        if (!(err instanceof SafeError)) throw err;
      }
    }
    return this.#askAt(point, fields, signal, { returnGeometry: 'false' });
  }

  async #askAt(
    { lat, lon }: LatLon,
    fields: readonly string[],
    signal: AbortSignal,
    geometry: Record<string, string>,
  ): Promise<Feature[]> {
    const answer = await this.#request(
      '/query',
      {
        f: 'json',
        where: '1=1',
        geometry: JSON.stringify({ x: lon, y: lat }),
        geometryType: 'esriGeometryPoint',
        inSR: '4326',
        spatialRel: 'esriSpatialRelIntersects',
        outFields: fields.join(','),
        ...geometry,
      },
      signal,
    );
    return features(answer, fields);
  }

  /**
   * POST, so that the position is not in a URL that proxies and the source log.
   * No header of its own: the service allows a web page only a few (ADR-1058).
   */
  async #request(
    path: string,
    form: Record<string, string>,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const response = await this.#fetch(this.#url + path, {
      method: 'POST',
      body: new URLSearchParams(form),
      redirect: 'error',
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SafeError(`source answered ${response.status}`);
    }
    const body = await readJson(response);
    if (!isObject(body)) throw new SafeError('source did not answer with an object');
    // ArcGIS reports errors with HTTP 200
    if ('error' in body) {
      const code = isObject(body.error) ? Number(body.error.code) : NaN;
      throw new SafeError(`source answered with error ${code}`);
    }
    return body;
  }
}

/** The records of a query's answer, with coded values spelled out. */
function features(answer: Record<string, unknown>, fields: readonly string[]): Feature[] {
  if (answer.exceededTransferLimit) throw new SafeError('source left records out');
  if (!Array.isArray(answer.features)) throw new SafeError('source answered without records');
  if (answer.features.length === 0) return [];
  if (!Array.isArray(answer.fields)) throw new SafeError('source did not describe its fields');
  const names = codedNames(answer.fields);
  return answer.features.map((feature: unknown) => {
    const attributes = isObject(feature) ? feature.attributes : undefined;
    if (!isObject(attributes)) throw new SafeError('source sent a malformed record');
    const spelled = fields.map((field) => {
      const value = attributes[field];
      if (value !== null && typeof value !== 'string' && typeof value !== 'number') {
        throw new SafeError(`source sent no usable ${field}`);
      }
      return [field, names.get(field)?.get(value) ?? value];
    });
    const shape = isObject(feature) && isObject(feature.geometry) ? feature.geometry : undefined;
    return { attributes: Object.fromEntries(spelled), outline: toOutline(shape?.rings) };
  });
}

async function readJson(response: Response): Promise<unknown> {
  const text = await readText(response);
  try {
    return JSON.parse(text);
  } catch {
    throw new SafeError('source did not answer with JSON');
  }
}

/** With a reader, because not every browser can iterate over a body. */
async function readText(response: Response): Promise<string> {
  const tooMuch = () => new SafeError('source answered with too much data');
  // React Native has no streams.
  if (!response.body) {
    const text = await response.text();
    if (text.length > MAX_BYTES) throw tooMuch();
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw tooMuch();
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Field name to code to meaning, from the domains that a query response describes. */
function codedNames(fields: unknown[]): Map<string, Map<unknown, string>> {
  const names = new Map<string, Map<unknown, string>>();
  for (const field of fields) {
    if (!isObject(field) || typeof field.name !== 'string') continue;
    const values = isObject(field.domain) ? field.domain.codedValues : undefined;
    if (!Array.isArray(values)) continue;
    const codes = new Map<unknown, string>();
    for (const value of values) {
      if (isObject(value) && typeof value.name === 'string') codes.set(value.code, value.name);
    }
    names.set(field.name, codes);
  }
  return names;
}
