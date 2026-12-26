import { readTerrainTile, type TerrainTile } from '@mkfa/core/terrain';
import { nextTask } from '../turns';

/** Terrain Tiles, which need no key; what is asked of whoever uses them is in ADR-1110. */
export const TERRAIN_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
/** A route that needs more is not looked up: some 250 km, and 10 MB to load. */
export const MOST_TILES = 100;
const AT_ONCE = 4;
const TIMEOUT_MS = 20_000;

/** `later`: without a connection, or the service is busy. `never`: asking again does not help. */
type Failure = 'later' | 'never';

/**
 * Adds the tiles that `tiles` does not have yet. The first one that cannot be had ends it, and
 * what has arrived until then stays. The browser and Android keep the files for the next time.
 */
export async function loadTerrain(
  names: Iterable<string>,
  tiles: Map<string, TerrainTile>,
  signal: AbortSignal,
): Promise<Failure | 'loaded'> {
  const missing = [...names].filter((name) => !tiles.has(name));
  const failures = new Set<Failure>();
  const work = async () => {
    for (let name; failures.size === 0 && !signal.aborted && (name = missing.pop());) {
      const found = await load(name, signal);
      if (typeof found === 'string') failures.add(found);
      else tiles.set(name, found);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (failures.has('never')) return 'never';
  return failures.has('later') ? 'later' : 'loaded';
}

/** No error leaves here: its text could name the tile, and so the place. */
async function load(name: string, signal: AbortSignal): Promise<TerrainTile | Failure> {
  const attempt = new AbortController();
  const abort = () => attempt.abort();
  const timeout = setTimeout(abort, TIMEOUT_MS);
  signal.addEventListener('abort', abort);
  let file: Uint8Array;
  try {
    const response = await fetch(`${TERRAIN_URL}/${name}.png`, { signal: attempt.signal });
    if (!response.ok) return response.status >= 500 || response.status === 429 ? 'later' : 'never';
    file = new Uint8Array(await response.arrayBuffer());
  } catch {
    return 'later';
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
  await nextTask();
  try {
    return readTerrainTile(file);
  } catch {
    return 'never';
  }
}
