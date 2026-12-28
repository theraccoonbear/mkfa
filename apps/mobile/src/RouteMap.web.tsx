import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import type { GeoJSONSource, Map } from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { createMap, setStyle, uncached, type Overlay } from './browserMap';
import { CentreButton } from './CentreButton';
import { bounds, ends, toLines, toMultiPoint } from './geo';
import { parcelLayers, parcelShapes } from './land/shapes';
import { MapNotice, NoSignal, nothingIn } from './MapNotice';
import {
  EXAMPLE_NOTICE_BOTTOM,
  examplePadding,
  followedLines,
  gapRing,
  positionCircles,
  rideLines,
  routeLine,
  routePadding,
  symbolLayouts,
  type Corrected,
  type Padding,
} from './mapStyle';
import { SYMBOL_SVGS } from './mapSymbols';
import { useMapStyle } from './useMapStyle';

/** RouteMap for the browser. The credit is drawn by Attribution. */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  const lines = useMemo(() => [route], [route]);
  return <LineMap lines={lines} padding={examplePadding} noticeBottom={EXAMPLE_NOTICE_BOTTOM} />;
}

/**
 * TrackMap for the browser: while `live` it follows the last point until it is
 * moved by hand; otherwise it shows the whole recording. `id` tells recordings apart.
 * `above` and `followed` are as in RouteMap.tsx.
 */
export function TrackMap({
  stretches,
  live,
  id,
  padding = routePadding,
  noticeTop,
  above,
  corrected,
  gapEnds,
  rides,
  parcels,
  followed,
}: {
  stretches: readonly (readonly LatLon[])[];
  live: boolean;
  id: number | undefined;
  padding?: Padding;
  noticeTop?: number;
  above?: ReactNode;
  corrected?: Corrected | undefined;
  gapEnds?: readonly LatLon[] | undefined;
  rides?: readonly (readonly LatLon[])[] | undefined;
  /** The parcels around the last point. */
  parcels?: readonly Outline[] | undefined;
  followed?: readonly (readonly LatLon[])[];
}) {
  // A new map also has to ask for its style anew.
  return (
    <LineMap
      key={Object.values(padding).join()}
      lines={stretches}
      padding={padding}
      noticeTop={noticeTop}
      above={above}
      live={live}
      id={id}
      markEnds
      corrected={corrected}
      gapEnds={gapEnds}
      rides={rides}
      parcels={parcels}
      followed={followed}
    />
  );
}

const NONE: readonly [] = [];

/** Close enough to see the path that is walked, as on Android. */
const LIVE_ZOOM = 15;

/** Each geometry with its kind. */
const collection = (geometries: Record<string, GeoJSON.Geometry>): GeoJSON.GeoJSON => ({
  type: 'FeatureCollection',
  features: Object.entries(geometries).map(([kind, geometry]) => ({
    type: 'Feature',
    properties: { kind },
    geometry,
  })),
});

/**
 * The line and the position at its end while it is `live`, and apart from them what is drawn with
 * images: a source is shown only once its images are there, and the route must not wait for them.
 */
const shapes = (
  lines: readonly (readonly LatLon[])[],
  markEnds: boolean,
  live: boolean,
  corrected?: Corrected,
  gapEnds: readonly LatLon[] = NONE,
  rides: readonly (readonly LatLon[])[] = NONE,
) => {
  const { first, last } = ends(markEnds ? lines : []);
  return {
    route: collection({
      line: toLines(lines.filter((one) => !rides.includes(one))),
      rides: toLines(rides),
      gapEnds: toMultiPoint(gapEnds),
      position: toMultiPoint(live && last ? [last] : []),
    }),
    symbols: collection({
      leftOut: toMultiPoint(corrected?.leftOut ?? []),
      moved: toMultiPoint(corrected?.moved ?? []),
      start: toMultiPoint(first ? [first] : []),
      end: toMultiPoint(!live && last ? [last] : []),
    }),
  };
};

/** Gives the map a symbol that its style lacks, as sharp as the screen shows it. */
async function addSymbol(map: Map, id: string): Promise<void> {
  const svg = Object.entries(SYMBOL_SVGS).find(([name]) => name === id)?.[1];
  if (!svg) return;
  const pixelRatio = Math.ceil(window.devicePixelRatio);
  const image = new Image(24 * pixelRatio, 24 * pixelRatio);
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio });
}

function LineMap({
  lines,
  padding: { top, right, bottom, left },
  noticeBottom,
  noticeTop,
  above,
  live = false,
  id,
  markEnds = false,
  corrected,
  gapEnds,
  rides,
  parcels = NONE,
  followed = NONE,
}: {
  lines: readonly (readonly LatLon[])[];
  padding: Padding;
  noticeBottom?: number;
  noticeTop?: number | undefined;
  above?: ReactNode;
  live?: boolean;
  id?: number | undefined;
  markEnds?: boolean;
  corrected?: Corrected | undefined;
  gapEnds?: readonly LatLon[] | undefined;
  rides?: readonly (readonly LatLon[])[] | undefined;
  parcels?: readonly Outline[] | undefined;
  followed?: readonly (readonly LatLon[])[] | undefined;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const data = useRef(shapes(lines, markEnds, live, corrected, gapEnds, rides));
  const land = useRef(parcelShapes(parcels));
  const ahead = useRef(toLines(followed));
  const { style, state, reports } = useMapStyle(uncached);
  const [moved, setMoved] = useState(false);
  const last = lines.at(-1)?.at(-1);
  const located = last !== undefined;

  useEffect(() => {
    if (!container.current) return;
    const created = createMap({ container: container.current }, reports);
    created.setMissingStyleImageResolver((id) => addSymbol(created, id));
    // What has been recorded while the first style was loading.
    created.once('style.load', () => {
      created.getSource<GeoJSONSource>('route')?.setData(data.current.route);
      created.getSource<GeoJSONSource>('symbols')?.setData(data.current.symbols);
      created.getSource<GeoJSONSource>('parcels')?.setData(land.current);
      created.getSource<GeoJSONSource>('followed')?.setData(ahead.current);
    });
    // Only a movement by hand comes from an event of the browser.
    created.on('movestart', ({ originalEvent }) => originalEvent && setMoved(true));
    map.current = created;
    return () => created.remove();
  }, [reports]);

  useEffect(() => {
    if (map.current)
      setStyle(map.current, style, drawing(data.current, land.current, ahead.current));
  }, [style]);

  useEffect(() => {
    data.current = shapes(lines, markEnds, live, corrected, gapEnds, rides);
    map.current?.getSource<GeoJSONSource>('route')?.setData(data.current.route);
    map.current?.getSource<GeoJSONSource>('symbols')?.setData(data.current.symbols);
  }, [lines, markEnds, live, corrected, gapEnds, rides]);

  useEffect(() => {
    land.current = parcelShapes(parcels);
    map.current?.getSource<GeoJSONSource>('parcels')?.setData(land.current);
  }, [parcels]);

  useEffect(() => {
    ahead.current = toLines(followed);
    map.current?.getSource<GeoJSONSource>('followed')?.setData(ahead.current);
    if (located || followed.length === 0) return;
    map.current?.fitBounds(bounds(followed.flat()), {
      padding: { top, right, bottom, left },
      animate: false,
    });
  }, [followed, located, top, right, bottom, left]);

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
      <NoSignal
        state={state}
        empty={!last && nothingIn(followed, parcels, corrected?.leftOut, corrected?.moved)}
      />
      {above === undefined ? (
        <MapNotice state={state} bottom={noticeBottom} top={noticeTop} />
      ) : (
        <View style={styles.over} pointerEvents="box-none">
          {above}
          {live && moved && <CentreButton onPress={() => setMoved(false)} />}
          <MapNotice state={state} between />
        </View>
      )}
    </>
  );
}

const drawing = (
  { route, symbols }: ReturnType<typeof shapes>,
  land: GeoJSON.GeoJSON,
  ahead: GeoJSON.GeoJSON,
): Overlay => ({
  sources: {
    parcels: { type: 'geojson', data: land },
    followed: { type: 'geojson', data: ahead },
    route: { type: 'geojson', data: route },
    symbols: { type: 'geojson', data: symbols },
  },
  layers: [
    ...parcelLayers('parcels'),
    ...followedLines,
    ...rideLines.map((layer): Overlay['layers'][number] => ({
      ...layer,
      source: 'route',
      filter: ['==', ['get', 'kind'], 'rides'],
    })),
    {
      id: 'route-line',
      type: 'line',
      source: 'route',
      filter: ['==', ['get', 'kind'], 'line'],
      ...routeLine,
    },
    {
      id: 'gap-ends',
      type: 'circle',
      source: 'route',
      filter: ['==', ['get', 'kind'], 'gapEnds'],
      ...gapRing,
    },
    ...(['leftOut', 'moved', 'start', 'end'] as const).map((kind): Overlay['layers'][number] => ({
      id: `${kind}-symbols`,
      type: 'symbol',
      source: 'symbols',
      filter: ['==', ['get', 'kind'], kind],
      layout: symbolLayouts[kind],
    })),
    ...positionCircles.map((layer): Overlay['layers'][number] => ({
      ...layer,
      source: 'route',
      filter: ['==', ['get', 'kind'], 'position'],
    })),
  ],
});

const styles = StyleSheet.create({
  over: { flexGrow: 1, justifyContent: 'space-between', gap: 8, paddingBottom: 8 },
});
