import type { StyleSpecification } from 'maplibre-gl';
import { MAP_STYLE_URL } from '../mapStyle';
import { MAX_ZOOM, sample, type Box } from './area';

const TIMEOUT_MS = 20_000;
const AT_ONCE = 4;
/** OpenFreeMap's description of its tiles may be kept for as long. */
const FRESH_MS = 3_600_000;
/** OpenFreeMap asks for the name of the app in requests for a download. */
const headers = { 'User-Agent': 'io.github.theraccoonbear.mkfa' };

/** No error leaves here with its text: it could name a tile, and so the place. */
async function ask(url: string, method: 'GET' | 'HEAD', signal?: AbortSignal): Promise<Response> {
  const attempt = new AbortController();
  const abort = () => attempt.abort();
  const timeout = setTimeout(abort, TIMEOUT_MS);
  signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(url, { method, headers, signal: attempt.signal });
    if (response.ok) return response;
  } catch {
    // Said below.
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
  throw new Error('no answer from the map server');
}

let last: { readonly style: StyleSpecification; readonly at: number } | undefined;

/**
 * The style of the map with the addresses of its tiles written into it. MapLibre finds a stored
 * tile only by its address, which has a date in it and changes about every week (ADR-1114).
 */
export async function pinnedStyle(): Promise<StyleSpecification> {
  if (last && Date.now() - last.at < FRESH_MS) return last.style;
  const style = (await (await ask(MAP_STYLE_URL, 'GET')).json()) as StyleSpecification;
  const sources = await Promise.all(
    Object.entries(style.sources).map(async ([name, source]) => {
      if (!('url' in source) || source.type === 'image' || source.url === undefined) {
        return [name, source] as const;
      }
      const { url, ...rest } = source;
      const { tiles, minzoom, maxzoom, scheme } = await (await ask(url, 'GET')).json();
      if (!Array.isArray(tiles)) throw new Error('no answer from the map server');
      const found = { tiles, minzoom, maxzoom: Math.min(maxzoom ?? MAX_ZOOM, MAX_ZOOM), scheme };
      return [name, { ...rest, ...found }] as const;
    }),
  );
  // Through JSON, which leaves out what is undefined.
  const pinned = JSON.parse(JSON.stringify({ ...style, sources: Object.fromEntries(sources) }));
  last = { style: pinned, at: Date.now() };
  return pinned;
}

const known = new Map<string, number>();

/** The sizes of some of the closest tiles in a box, without loading them. */
export async function sampleSizes(
  box: Box,
  style: StyleSpecification,
  signal: AbortSignal,
): Promise<number[]> {
  const vector = Object.values(style.sources).find(({ type }) => type === 'vector');
  const template = vector && 'tiles' in vector ? vector.tiles?.[0] : undefined;
  if (!template) throw new Error('no answer from the map server');
  const urls = sample(box).map(([x, y]) =>
    template.replace('{z}', String(MAX_ZOOM)).replace('{x}', String(x)).replace('{y}', String(y)),
  );
  const missing = urls.filter((url) => !known.has(url));
  const work = async () => {
    for (let url; (url = missing.pop());) {
      const size = (await ask(url, 'HEAD', signal)).headers.get('content-length');
      if (size === null) throw new Error('no answer from the map server');
      known.set(url, Number(size));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return urls.map((url) => known.get(url) ?? 0);
}
