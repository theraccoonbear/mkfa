import type { StyleSpecification } from 'maplibre-gl';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { MAP_STYLE_URL, plainStyle } from './mapStyle';

/** How long the style may take before the route is drawn without it. */
const PATIENCE_MS = 5000;
/** After this a request for the style counts as failed. */
const TIMEOUT_MS = 20_000;
/** The time from one request to the next doubles from 2 s up to 30 s. */
const pause = (failures: number) => Math.min(2000 * 2 ** failures, 30_000);
/** The least pause after a request that has itself taken long. */
const MIN_PAUSE_MS = 2000;

/** `gaps`: some of the map data did not load. `plain`: there is none. */
export type MapState = 'ok' | 'gaps' | 'plain';

interface View {
  readonly style: string | StyleSpecification;
  readonly state: MapState;
  /** How often a style was given up before it had loaded. */
  readonly givenUp: number;
}

/**
 * The style for a map: the remote one, or one without data while that does not
 * load. The map reports what happens to the style it was given. MapLibre asks
 * for a failed tile only once and, given another style, never again for the
 * remote one, so the requests are repeated here (ADR-1032).
 */
export function useMapStyle(request: RequestInit) {
  const [view, setView] = useState<View>({ style: MAP_STYLE_URL, state: 'ok', givenUp: 0 });
  const [reports] = useState(() => follow(request, setView));
  useEffect(() => reports.start(), [reports]);
  const data = view.style !== plainStyle;
  useEffect(() => showsData(reports, data), [reports, data]);
  return { ...view, reports };
}

function follow(request: RequestInit, setView: (view: View) => void) {
  let style: string | StyleSpecification = MAP_STYLE_URL;
  let state: MapState = 'ok';
  let loaded = false;
  let failed = false;
  let failures = 0;
  let copies = 0;
  let givenUp = 0;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let asking: AbortController | undefined;

  const show = (next: typeof style, nextState: MapState) => {
    if (next === style && nextState === state) return;
    if (next !== style) loaded = failed = false;
    [style, state] = [next, nextState];
    setView({ style, state, givenUp });
  };
  const rest = () => {
    clearTimeout(waiting);
    asking?.abort();
    waiting = asking = undefined;
  };
  const retry = (spent = 0) => {
    if (waiting || asking || AppState.currentState === 'background') return;
    waiting = setTimeout(() => void ask(), Math.max(pause(failures++) - spent, MIN_PAUSE_MS));
  };
  const ask = async () => {
    rest();
    const attempt = (asking = new AbortController());
    const start = Date.now();
    const timeout = setTimeout(() => attempt.abort(), TIMEOUT_MS);
    let answer: StyleSpecification | undefined;
    try {
      const response = await fetch(MAP_STYLE_URL, { ...request, signal: attempt.signal });
      // A Wi-Fi login page answers too, but not with a style.
      if (response.ok) answer = anew((await response.json()) as StyleSpecification, ++copies);
    } catch {
      // Not reachable: the next request follows after a longer pause.
    }
    clearTimeout(timeout);
    if (asking !== attempt) return;
    asking = undefined;
    if (answer) show(answer, state);
    else retry(Date.now() - start);
  };

  return {
    start() {
      const patience = setTimeout(() => this.styleFailed(), PATIENCE_MS);
      const subscription = AppState.addEventListener('change', (now) => {
        if (now === 'background') rest();
        else if ((failed || style === plainStyle) && !waiting && !asking) {
          failures = 0;
          void ask();
        }
      });
      return () => {
        clearTimeout(patience);
        subscription.remove();
        rest();
      };
    },
    styleLoaded() {
      loaded = true;
      if (style !== plainStyle && state === 'plain') show(style, 'ok');
    },
    /** Also reported when a cached style is in use and cannot be renewed. */
    styleFailed() {
      if (loaded || style === plainStyle) return;
      givenUp++;
      show(plainStyle, 'plain');
      retry();
    },
    /** A tile or the description of a source did not load. */
    dataFailed() {
      if (style === plainStyle) return;
      failed = true;
      show(style, 'gaps');
      retry();
    },
    /** Nothing is being loaded any more; what failed counts as loaded. */
    finished() {
      if (style === plainStyle || failed) return;
      failures = 0;
      show(style, 'ok');
    },
  };
}

/** With new names for its sources, so that the map does not keep their failed tiles. */
function anew(style: StyleSpecification, copy: number): StyleSpecification {
  const rename = (source: string) => `${source}-${copy}`;
  return {
    ...style,
    sources: Object.fromEntries(
      Object.entries(style.sources).map(([source, value]) => [rename(source), value]),
    ),
    layers: style.layers.map((layer) =>
      'source' in layer ? { ...layer, source: rename(layer.source) } : layer,
    ) as StyleSpecification['layers'],
  };
}

const maps = new Map<object, boolean>();
const listeners = new Set<() => void>();

function showsData(map: object, shows: boolean) {
  const change = (update: () => void) => {
    update();
    listeners.forEach((listener) => listener());
  };
  change(() => maps.set(map, shows));
  return () => change(() => maps.delete(map));
}

/** False only while every map on the screen is without data, which then needs no credit. */
export function useMapDataShown(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => maps.size === 0 || [...maps.values()].includes(true),
  );
}
