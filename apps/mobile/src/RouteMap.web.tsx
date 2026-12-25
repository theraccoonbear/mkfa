import type { LatLon } from '@mkfa/core';
import { getVersion, Map, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { bounds, toLineString } from './geo';
import { MapNotice } from './MapNotice';
import {
  EXAMPLE_NOTICE_BOTTOM,
  examplePadding,
  routeLine,
  routePadding,
  type Padding,
} from './mapStyle';
import { useMapStyle } from './useMapStyle';

const uncached: RequestInit = { cache: 'no-cache' };

// Metro cannot bundle MapLibre's worker, so `npm run web:worker` puts it beside
// the page. The version keeps a cached worker from meeting a newer library.
setWorkerUrl(`${process.env['EXPO_BASE_URL'] ?? ''}/maplibre-gl-worker.mjs?v=${getVersion()}`);

/** RouteMap for the browser. The credit is drawn by Attribution. */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  const lines = useMemo(() => [route], [route]);
  return <LineMap lines={lines} padding={examplePadding} noticeBottom={EXAMPLE_NOTICE_BOTTOM} />;
}

/**
 * TrackMap for the browser: while `live` it follows the last point until it is
 * moved by hand; otherwise it shows the whole recording. `id` tells recordings apart.
 */
export function TrackMap({
  stretches,
  live,
  id,
  padding = routePadding,
}: {
  stretches: readonly (readonly LatLon[])[];
  live: boolean;
  id: number | undefined;
  padding?: Padding;
}) {
  // A new map also has to ask for its style anew.
  return (
    <LineMap
      key={Object.values(padding).join()}
      lines={stretches}
      padding={padding}
      live={live}
      id={id}
      markLast
    />
  );
}

/** Close enough to see the path that is walked, as on Android. */
const LIVE_ZOOM = 15;

/** The line, and its last point if that is marked. */
const shapes = (lines: readonly (readonly LatLon[])[], markLast: boolean): GeoJSON.GeoJSON => {
  const last = markLast ? lines.at(-1)?.at(-1) : undefined;
  const geometries: GeoJSON.Geometry[] = [
    {
      type: 'MultiLineString',
      // A single point makes no line.
      coordinates: lines
        .filter((line) => line.length > 1)
        .map((line) => toLineString(line).coordinates),
    },
    ...(last ? [{ type: 'Point' as const, coordinates: [last.lon, last.lat] }] : []),
  ];
  return {
    type: 'FeatureCollection',
    features: geometries.map((geometry) => ({ type: 'Feature', properties: {}, geometry })),
  };
};

function LineMap({
  lines,
  padding: { top, right, bottom, left },
  noticeBottom,
  live = false,
  id,
  markLast = false,
}: {
  lines: readonly (readonly LatLon[])[];
  padding: Padding;
  noticeBottom?: number;
  live?: boolean;
  id?: number | undefined;
  markLast?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const data = useRef(shapes(lines, markLast));
  const { style, state, reports } = useMapStyle(uncached);
  const [moved, setMoved] = useState(false);
  const last = lines.at(-1)?.at(-1);
  const located = last !== undefined;

  useEffect(() => {
    if (!container.current) return;
    const created = new Map({ container: container.current, attributionControl: false });
    created.on('style.load', () => {
      created.addSource('route', { type: 'geojson', data: data.current });
      created.addLayer({ id: 'route-line', type: 'line', source: 'route', ...routeLine });
      created.addLayer({
        id: 'last-point',
        type: 'circle',
        source: 'route',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 7,
          'circle-color': routeLine.paint['line-color'],
          'circle-stroke-color': 'white',
          'circle-stroke-width': 2,
        },
      });
      reports.styleLoaded();
    });
    created.on('error', (event) => {
      if ('sourceId' in event) reports.dataFailed();
      else reports.styleFailed();
    });
    created.on('idle', reports.finished);
    // Only a movement by hand comes from an event of the browser.
    created.on('movestart', ({ originalEvent }) => originalEvent && setMoved(true));
    map.current = created;
    return () => created.remove();
  }, [reports]);

  useEffect(() => {
    map.current?.setStyle(style, { diff: false });
  }, [style]);

  useEffect(() => {
    data.current = shapes(lines, markLast);
    map.current?.getSource<GeoJSONSource>('route')?.setData(data.current);
  }, [lines, markLast]);

  // Where the map begins, for each recording and again when it is finished.
  const newest = useRef(lines);
  newest.current = lines;
  useEffect(() => {
    const points = newest.current.flat();
    const end = points.at(-1);
    if (!located || !end) return;
    setMoved(false);
    if (live) map.current?.jumpTo({ center: end, zoom: LIVE_ZOOM });
    else {
      map.current?.fitBounds(bounds(points), {
        padding: { top, right, bottom, left },
        animate: false,
      });
    }
  }, [located, live, id, top, right, bottom, left]);

  const follows = live && !moved;
  useEffect(() => {
    if (follows && last) map.current?.easeTo({ center: last, duration: 500 });
  }, [follows, last]);

  return (
    <>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      <MapNotice state={state} bottom={noticeBottom} />
      {live && moved && (
        <Pressable accessibilityRole="button" style={styles.follow} onPress={() => setMoved(false)}>
          <Text style={styles.followText}>Follow</Text>
        </Pressable>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  follow: {
    position: 'absolute',
    top: 120,
    right: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: 'white',
  },
  followText: { color: '#a61e4d', fontSize: 16, fontWeight: '600' },
});
