import { createBrowserRecorder } from './browser/recorder';
import { createStore } from './browser/store';
import type { Recorder } from './types';
import { unavailable } from './unavailable';

/**
 * The live page and the previews of pull requests share an origin, so each has
 * a database and a lock of its own, named after its path (ADR-1059).
 */
const name = `mkfa${process.env['EXPO_BASE_URL'] ?? ''}/`;

/** Locks exist only on a page with HTTPS, where browsers give positions. */
const able =
  'indexedDB' in globalThis &&
  typeof navigator === 'object' &&
  'geolocation' in navigator &&
  'locks' in navigator;

export const recorder: Recorder = able
  ? createBrowserRecorder(createStore(indexedDB, name), name, navigator, document)
  : unavailable;

export const readForeignText = undefined;
/** The browser gives a single position itself. */
export const receiver = undefined;
