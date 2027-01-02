import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  LogManager,
  Map,
  NetworkManager,
  type MapProps,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CentreButton } from './CentreButton';
import { FacingStore, useFacingNow } from './facing/useFacing';
import { bounds, ends, metresPerPoint, sector, toLines, toLineString, toMultiPoint } from './geo';
import { kept } from './kept/kept';
import { keptFor, type Shown } from './kept/useKept';
import { parcelLayers, parcelShapes } from './land/shapes';
import { MapNotice, NoSignal, nothingIn } from './MapNotice';
import {
  CONE_LENGTH,
  coneLayers,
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
import { SYMBOL_PNGS } from './mapSymbolPngs';
import { useMapStyle } from './useMapStyle';

/** Points per source: only the source that grows is sent to the map again. */
const CHUNK = 500;
/** Most sources: a file from a stranger can have thousands of stretches. */
const MAX_SOURCES = 300;
/** The zoom that a live map begins with. */
const LIVE_ZOOM = 15;

/** URLSession would answer from its cache without a network. */
const uncached = { headers: { 'Cache-Control': 'no-cache' } };

/** MapLibre Native reports failed tiles and sources only in its log. */
const onDataFailed = new Set<() => void>();
function readLog({ message }: { message: string }): boolean {
  if (!/Failed to load (tile|source) /.test(message)) return false;
  onDataFailed.forEach((report) => report());
  return true;
}

/**
 * Only this file and land/PlaceMap.tsx import MapLibre Native; the browser build
 * takes RouteMap.web.tsx instead. The credit is drawn by Attribution.
 */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  const insets = useSafeAreaInsets();
  const padding = { ...examplePadding, bottom: examplePadding.bottom + insets.bottom };
  return (
    <BaseMap noticeBottom={EXAMPLE_NOTICE_BOTTOM} centre={middle(route)}>
      <Camera initialViewState={{ bounds: bounds(route), padding }} />
      <Line id="route" points={route} />
    </BaseMap>
  );
}

function middle(route: readonly LatLon[]): LatLon | undefined {
  if (route.length === 0) return undefined;
  const [west, south, east, north] = bounds(route);
  return { lat: (south + north) / 2, lon: (west + east) / 2 };
}

/**
 * A recording, with nothing drawn between its stretches. While `live` the map
 * follows the last point until it is moved by hand; otherwise it shows the
 * whole recording, with `padding` around it. `id` tells recordings apart.
 * With `noticeTop` the notice about the map is that far below its upper edge.
 * What is `above` the notice lies on the map too, and the view around the map
 * is at least as high as both.
 * Another line for the same recording does not move the map.
 * Its ends are marked: while `live` the last point is the position.
 * The route that is `followed` lies under the recording, and is shown whole until that has a point.
 * While `live` a cone at the position shows which way the phone is `facing`.
 */
export function TrackMap({
  stretches,
  live,
  id,
  padding = routePadding,
  noticeTop,
  above,
  parcels,
  corrected,
  gapEnds,
  rides,
  followed,
  facing,
}: {
  stretches: readonly (readonly LatLon[])[];
  live: boolean;
  id: number | undefined;
  padding?: Padding;
  noticeTop?: number;
  above?: ReactNode;
  corrected?: Corrected | undefined;
  /** Where the line ends and goes on because no position came. */
  gapEnds?: readonly LatLon[] | undefined;
  /** Those of the stretches that were not made on foot. */
  rides?: readonly (readonly LatLon[])[] | undefined;
  /** The parcels around the last point. */
  parcels?: readonly Outline[] | undefined;
  followed?: readonly (readonly LatLon[])[];
  /** Not in the browser yet. */
  facing?: FacingStore;
}) {
  const [moved, setMoved] = useState(false);
  const [zoom, setZoom] = useState(LIVE_ZOOM);
  const { first, last } = ends(stretches);
  const center: [number, number] | undefined = last && [last.lon, last.lat];
  const pieces = chunks(rides ? stretches.filter((one) => !rides.includes(one)) : stretches);
  const ahead = useMemo(
    () => followed && followed.length > 0 && bounds(followed.flat()),
    [followed],
  );
  const over =
    live && moved ? (
      <>
        {above}
        <CentreButton onPress={() => setMoved(false)} />
      </>
    ) : (
      above
    );
  return (
    <>
      <BaseMap
        onMove={() => setMoved(true)}
        onRegionDidChange={({ nativeEvent }) => setZoom(Math.round(nativeEvent.zoom * 10) / 10)}
        noticeTop={noticeTop}
        above={over}
        centre={live ? (last ?? middle(followed?.flat() ?? [])) : middle(stretches.flat())}
        empty={!last && nothingIn(followed, parcels, corrected?.leftOut, corrected?.moved)}
      >
        {!center && ahead && (
          <Camera key="followed" initialViewState={{ bounds: ahead, padding }} />
        )}
        {center &&
          (live ? (
            <Camera
              key={`live-${id}`}
              initialViewState={{ center, zoom: LIVE_ZOOM }}
              {...(!moved && { center, duration: 500 })}
            />
          ) : (
            <Camera
              key={`whole-${id}`}
              initialViewState={{ bounds: bounds(stretches.flat()), padding }}
            />
          ))}
        <Images images={SYMBOL_PNGS} />
        {/*
         * Lines are added as the route grows, and on Android a new style adds all sources in any
         * order. So each layer except the lowest names a neighbour, and those named are there
         * even if empty: a chain from the parcels up, with the lines directly below the rings.
         */}
        <Parcels parcels={parcels} />
        <FollowedLine stretches={followed} />
        {rides && rides.length > 0 && (
          <GeoJSONSource id="rides" data={toLines(rides)}>
            {rideLines.map((layer, i) => (
              <Layer key={layer.id} beforeId={rideLines[i + 1]?.id ?? 'gap-ends'} {...layer} />
            ))}
          </GeoJSONSource>
        )}
        {pieces.length > MAX_SOURCES ? (
          <GeoJSONSource
            id={`track-${id}`}
            data={{
              type: 'MultiLineString',
              coordinates: pieces.map(({ points }) => toLineString(points).coordinates),
            }}
          >
            <Layer id={`track-${id}-line`} type="line" beforeId="gap-ends" {...routeLine} />
          </GeoJSONSource>
        ) : (
          pieces.map(({ key, points }) => (
            <Line
              key={`${id}-${key}`}
              id={`track-${id}-${key}`}
              points={points}
              beforeId="gap-ends"
            />
          ))
        )}
        <GeoJSONSource id="gapEnds" data={toMultiPoint(gapEnds ?? [])}>
          <Layer id="gap-ends" type="circle" afterId="followed-middle" {...gapRing} />
        </GeoJSONSource>
        <GeoJSONSource id="leftOut" data={toMultiPoint(corrected?.leftOut ?? [])}>
          <Layer
            id="leftOut-symbols"
            type="symbol"
            afterId="gap-ends"
            layout={symbolLayouts.leftOut}
          />
        </GeoJSONSource>
        <GeoJSONSource id="moved" data={toMultiPoint(corrected?.moved ?? [])}>
          <Layer
            id="moved-symbols"
            type="symbol"
            afterId="leftOut-symbols"
            layout={symbolLayouts.moved}
          />
        </GeoJSONSource>
        <GeoJSONSource id="first" data={toMultiPoint(first ? [first] : [])}>
          <Layer
            id="route-start"
            type="symbol"
            afterId="moved-symbols"
            layout={symbolLayouts.start}
          />
        </GeoJSONSource>
        {live && <Cone facing={facing ?? NOWHERE} place={last} zoom={zoom} />}
        {center && (
          <GeoJSONSource id="last" data={{ type: 'Point', coordinates: center }}>
            {live ? (
              positionCircles.map((layer, i) => (
                <Layer
                  key={layer.id}
                  afterId={positionCircles[i - 1]?.id ?? 'facing-line'}
                  {...layer}
                />
              ))
            ) : (
              <Layer
                id="route-end"
                type="symbol"
                afterId="route-start"
                layout={symbolLayouts.end}
              />
            )}
          </GeoJSONSource>
        )}
      </BaseMap>
    </>
  );
}

/**
 * Android only. Without a network MapLibre there holds requests back and does
 * not report them as failed, and in the background it repeats failed ones. A map
 * that is being kept goes on loading there.
 */
function useConnection() {
  useEffect(() => {
    const loading = () => kept.maps().some(({ state }) => state === 'loading');
    let connected: boolean | undefined;
    const follow = () => {
      const next = AppState.currentState !== 'background' || loading();
      if (next !== connected) NetworkManager.setConnected(next);
      connected = next;
    };
    follow();
    const subscription = AppState.addEventListener('change', follow);
    const unsubscribe = kept.subscribe(follow);
    return () => {
      subscription.remove();
      unsubscribe();
    };
  }, []);
}

/**
 * A map with its notice. `onMove` is called when somebody moves it by hand. Around `centre` it
 * begins: until it is on the screen, a kept map is chosen by that.
 * `empty` means that nothing is drawn on it.
 */
export function BaseMap({
  children,
  onMove,
  noticeBottom,
  noticeTop,
  centre,
  onRegionDidChange,
  above,
  empty = false,
  map,
  ...more
}: {
  children: ReactNode;
  map?: Ref<MapRef>;
  onMove?: () => void;
  noticeBottom?: number;
  noticeTop?: number | undefined;
  centre?: LatLon | undefined;
  above?: ReactNode;
  empty?: boolean;
} & Pick<
  MapProps,
  'onPress' | 'onLongPress' | 'onRegionDidChange' | 'touchPitch' | 'touchRotate'
>) {
  const shown = useRef<Shown>(undefined);
  const start = useRef(centre);
  start.current = centre;
  const findKept = useCallback(() => {
    const view = shown.current ?? (start.current && { centre: start.current });
    return view && keptFor(view);
  }, []);
  const { style, state, givenUp, reports } = useMapStyle(uncached, findKept);
  useEffect(() => kept.subscribe(reports.changed), [reports]);
  useConnection();
  useEffect(() => {
    LogManager.onLog(readLog);
    onDataFailed.add(reports.dataFailed);
    return () => void onDataFailed.delete(reports.dataFailed);
  }, [reports]);
  return (
    <>
      <Map
        // On Android a style that replaces one that never loaded would lose the layers.
        key={givenUp}
        {...(map && { ref: map })}
        // With the default surface, views that appear later stay hidden behind the map.
        androidView="texture"
        style={StyleSheet.absoluteFill}
        mapStyle={typeof style === 'string' ? style : JSON.stringify(style)}
        attribution={false}
        logo={false}
        testID="map"
        onDidFinishLoadingStyle={reports.styleLoaded}
        onDidFailLoadingMap={reports.styleFailed}
        onDidFinishLoadingMap={reports.finished}
        onRegionWillChange={(event) => {
          if (event.nativeEvent.userInteraction) onMove?.();
        }}
        onRegionDidChange={(event) => {
          const { center, bounds: box, zoom } = event.nativeEvent;
          shown.current = { centre: { lat: center[1], lon: center[0] }, box, zoom };
          reports.changed();
          onRegionDidChange?.(event);
        }}
        {...more}
      >
        {children}
      </Map>
      <NoSignal state={state} empty={empty} />
      {above === undefined ? (
        <MapNotice state={state} bottom={noticeBottom} top={noticeTop} />
      ) : (
        <View style={styles.over} pointerEvents="box-none">
          {above}
          <MapNotice state={state} between />
        </View>
      )}
    </>
  );
}

const NOWHERE = new FacingStore();

/** On the map even when it is empty: the position lies on it. */
function Cone({
  facing,
  place,
  zoom,
}: {
  facing: FacingStore;
  place: LatLon | undefined;
  zoom: number;
}) {
  const now = useFacingNow(facing);
  const shape = useMemo((): GeoJSON.GeoJSON => {
    if (!place || now?.state !== 'known') return { type: 'FeatureCollection', features: [] };
    const metres = CONE_LENGTH * metresPerPoint(place.lat, zoom);
    return sector(place, now.bearing, now.width, metres);
  }, [place, now, zoom]);
  return (
    <GeoJSONSource id="facing" data={shape}>
      {coneLayers.map((layer, i) => (
        <Layer key={layer.id} afterId={coneLayers[i - 1]?.id ?? 'route-start'} {...layer} />
      ))}
    </GeoJSONSource>
  );
}

/** On the map even when it is empty: everything else lies above it. */
function Parcels({ parcels = NONE }: { parcels: readonly Outline[] | undefined }) {
  const shapes = useMemo(() => parcelShapes(parcels), [parcels]);
  return (
    <GeoJSONSource id="parcels" data={shapes}>
      {parcelLayers('parcels').map((layer, i, all) => {
        const below = all[i - 1];
        return <Layer key={layer.id} {...(below && { afterId: below.id })} {...layer} />;
      })}
    </GeoJSONSource>
  );
}

const NONE: readonly [] = [];

/** On the map even when it is empty, as the parcels. */
const FollowedLine = memo(function FollowedLine({
  stretches = NONE,
}: {
  stretches: readonly (readonly LatLon[])[] | undefined;
}) {
  return (
    <GeoJSONSource id="followed" data={toLines(stretches)}>
      {followedLines.map((layer, i) => (
        <Layer key={layer.id} afterId={followedLines[i - 1]?.id ?? 'parcel-line'} {...layer} />
      ))}
    </GeoJSONSource>
  );
});

/** While recording, the newest part is judged anew each time and mostly comes out the same. */
const Line = memo(
  function Line({
    id,
    points,
    beforeId,
  }: {
    id: string;
    points: readonly LatLon[];
    /** Never changes for a line. */
    beforeId?: string;
  }) {
    return (
      <GeoJSONSource id={id} data={toLineString(points)}>
        <Layer id={`${id}-line`} type="line" {...(beforeId && { beforeId })} {...routeLine} />
      </GeoJSONSource>
    );
  },
  (a, b) =>
    a.id === b.id &&
    a.points.length === b.points.length &&
    a.points.every((point, i) => {
      const other = b.points[i];
      return point.lat === other?.lat && point.lon === other.lon;
    }),
);

/** Each stretch in pieces that share their end points. A single point makes no line. */
export function chunks(stretches: readonly (readonly LatLon[])[]) {
  return stretches.flatMap((stretch, s) => {
    const pieces: { key: string; points: readonly LatLon[] }[] = [];
    for (let from = 0; from + 1 < stretch.length; from += CHUNK) {
      pieces.push({ key: `${s}-${from}`, points: stretch.slice(from, from + CHUNK + 1) });
    }
    return pieces;
  });
}

const styles = StyleSheet.create({
  over: { flexGrow: 1, justifyContent: 'space-between', gap: 8, paddingBottom: 8 },
});
