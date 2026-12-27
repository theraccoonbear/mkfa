import {
  OfflineManager,
  type OfflinePack,
  type OfflinePackStatus,
} from '@maplibre/maplibre-react-native';
import { Paths } from 'expo-file-system';
import type { StyleSpecification } from 'maplibre-gl';
import { keptMap } from '../../modules/kept-map';
import { countTiles, MAX_BYTES, MAX_ESTIMATE, MAX_TILES, MAX_ZOOM, MIN_ZOOM } from './area';
import type { Kept, KeptMap } from './types';

const WATCH_MS = 1000;
/** After so long without anything new, the requests are made anew. */
const STUCK_MS = 30_000;
/** The number of files is told later than a request that failed. */
const LATE_MS = 2000;
/** Room that is left to the phone, and so to recordings. */
const RESERVE = 100_000_000;

/**
 * Where MapLibre finds the style of a kept map. It is only a name: the app puts the style there
 * itself. The server has nothing under it, so that a lost style shows as missing tiles.
 */
const styleUrl = (keptAt: number) => `https://tiles.openfreemap.org/kept-by-mkfa/${keptAt}`;

let maps: readonly KeptMap[] = [];
const packs = new Map<string, OfflinePack>();
const listeners = new Set<() => void>();
let started = false;
let busy = false;
let stopped = false;
let watching: ReturnType<typeof setInterval> | undefined;
/** When and at how many files the download last went on. */
let progress = { files: 0, at: 0 };
/** The most files the download has had: when it goes on, it first counts those again. */
let most = 0;
/** When a request last failed. */
let failedAt = 0;

function change(next: readonly KeptMap[]) {
  maps = [...next].sort((a, b) => b.keptAt - a.keptAt);
  for (const listener of listeners) listener();
  const loading = maps.some(({ state }) => state === 'loading');
  if (loading) watching ??= setInterval(() => void watch(), WATCH_MS);
  else {
    clearInterval(watching);
    watching = undefined;
  }
}

function update(id: string, more: Partial<KeptMap>) {
  change(maps.map((map) => (map.id === id ? { ...map, ...more } : map)));
}

/** Maps of the same week share the object, so that going from one to the other loads no style. */
const styles = new Map<string, StyleSpecification>();
function shared(style: StyleSpecification): StyleSpecification {
  const text = JSON.stringify(style);
  const same = styles.get(text) ?? style;
  styles.set(text, same);
  return same;
}

function read(pack: OfflinePack): KeptMap | undefined {
  const { keptAt, style } = pack.metadata;
  if (typeof keptAt !== 'number' || typeof style !== 'object' || style === null) return undefined;
  packs.set(pack.id, pack);
  return {
    id: pack.id,
    box: pack.bounds,
    keptAt,
    style: shared(style as StyleSpecification),
    state: 'loading',
    share: 0,
    bytes: 0,
    letters: 0,
  };
}

const hasAll = ({ box, style }: KeptMap, { completedTileCount }: OfflinePackStatus) =>
  completedTileCount >= countTiles(box, style.sources);

/** What a status says about a map that is being loaded. */
function follow(id: string, status: OfflinePackStatus) {
  const map = maps.find((one) => one.id === id);
  if (map?.state !== 'loading') return;
  if (status.completedResourceSize > MAX_BYTES) {
    stopped = true;
    void remove(id).catch(() => update(id, { state: 'broken' }));
    return;
  }
  const { completedResourceCount: files, completedTileSize: bytes } = status;
  const letters = status.completedResourceSize - bytes;
  if (status.state === 'complete') {
    OfflineManager.removeListener(id);
    update(id, { state: hasAll(map, status) ? 'kept' : 'broken', share: 1, bytes, letters });
    return;
  }
  if (files > progress.files) progress = { files, at: Date.now() };
  const isNew = files > most && Date.now() - failedAt > LATE_MS;
  most = Math.max(most, files);
  const needed = Math.max(status.requiredResourceCount, countTiles(map.box, map.style.sources));
  update(id, {
    // It counts from the beginning again when it goes on.
    share: Math.max(map.share, Math.min(1, files / needed)),
    problem: isNew ? undefined : map.problem,
  });
}

/** The space can fill up, and MapLibre waits ever longer before it asks a lost server again. */
async function watch() {
  const map = maps.find(({ state }) => state === 'loading');
  const pack = map && packs.get(map.id);
  if (!pack || busy) return;
  busy = true;
  try {
    if (Paths.availableDiskSpace < RESERVE) {
      if (map.problem !== 'space') {
        await pack.pause();
        update(map.id, { problem: 'space' });
      }
      return;
    }
    if (map.problem === 'space') {
      progress = { files: 0, at: Date.now() };
      update(map.id, { problem: undefined });
      await pack.resume();
      return;
    }
    follow(map.id, await pack.status());
    if (Date.now() - progress.at < STUCK_MS) return;
    progress = { files: 0, at: Date.now() };
    update(map.id, { problem: 'connection' });
    await pack.pause();
    await pack.resume();
  } catch {
    // Asked again in a second.
  } finally {
    busy = false;
  }
}

const onProgress = ({ id }: OfflinePack, status: OfflinePackStatus) => follow(id, status);
/** The text of the error is dropped: it is about a request, and so about a place. */
const onError = ({ id }: OfflinePack) => {
  failedAt = Date.now();
  const map = maps.find((one) => one.id === id);
  if (map?.state === 'loading' && !map.problem) update(id, { problem: 'connection' });
};

/** Lists a map of the store, and goes on with it if it is not complete. */
async function list(pack: OfflinePack) {
  const map = read(pack);
  if (!keptMap || !map || maps.some(({ id }) => id === map.id)) return;
  const status = await pack.status();
  if (hasAll(map, status)) {
    const bytes = status.completedTileSize;
    const letters = status.completedResourceSize - bytes;
    change([...maps, { ...map, state: 'kept', share: 1, bytes, letters }]);
    return;
  }
  await keptMap.putStyle(styleUrl(map.keptAt), JSON.stringify(map.style));
  // Also makes MapLibre go on with it.
  await OfflineManager.addListener(map.id, onProgress, onError);
  progress = { files: 0, at: Date.now() };
  most = status.completedResourceCount;
  change([...maps, map]);
}

async function readStore(wait = 1000) {
  let failed = false;
  try {
    await keptMap?.ready();
    for (const pack of await OfflineManager.getPacks()) {
      await list(pack).catch(() => (failed = true));
    }
  } catch {
    failed = true;
  }
  if (!failed) return;
  // Without the error, which could name a place.
  console.warn('The kept maps could not be read. They are read again.');
  setTimeout(() => void readStore(wait * 2), wait);
}

function start() {
  if (started || !keptMap) return;
  started = true;
  void readStore();
}

async function remove(id: string) {
  OfflineManager.removeListener(id);
  await OfflineManager.deletePack(id);
  packs.delete(id);
  change(maps.filter((map) => map.id !== id));
}

export const kept: Kept = {
  available: keptMap !== undefined,
  start,
  maps: () => maps,
  subscribe(listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  async keep(box, style, bytes) {
    if (!keptMap || maps.some(({ state }) => state === 'loading')) return 'failed';
    if (countTiles(box, style.sources) > MAX_TILES || bytes > MAX_ESTIMATE) return 'too large';
    try {
      if (Paths.availableDiskSpace < RESERVE + 2 * bytes) return 'no space';
      stopped = false;
      const keptAt = Date.now();
      await keptMap.putStyle(styleUrl(keptAt), JSON.stringify(style));
      progress = { files: 0, at: Date.now() };
      most = 0;
      const pack = await OfflineManager.createPack(
        {
          mapStyle: styleUrl(keptAt),
          bounds: [...box],
          minZoom: MIN_ZOOM,
          maxZoom: MAX_ZOOM,
          metadata: { keptAt, style },
        },
        onProgress,
        onError,
      );
      const map = read(pack);
      if (map) change([...maps, map]);
      return undefined;
    } catch {
      return 'failed';
    }
  },
  remove,
  stopped: () => stopped,
};
