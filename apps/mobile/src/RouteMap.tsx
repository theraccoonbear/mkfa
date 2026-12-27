import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  LogManager,
  Map,
  NetworkManager,
  type MapProps,
} from '@maplibre/maplibre-react-native';
import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CentreButton } from './CentreButton';
import { bounds, ends, toLines, toLineString, toMultiPoint } from './geo';
import { parcelLayers, parcelShapes } from './land/shapes';
import { MapNotice } from './MapNotice';
import {
  EXAMPLE_NOTICE_BOTTOM,
  examplePadding,
  followedLines,
  positionCircles,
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
    <BaseMap noticeBottom={EXAMPLE_NOTICE_BOTTOM}>
      <Camera initialViewState={{ bounds: bounds(route), padding }} />
      <Line id="route" points={route} />
    </BaseMap>
  );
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
  followed,
}: {
  stretches: readonly (readonly LatLon[])[];
  live: boolean;
  id: number | undefined;
  padding?: Padding;
  noticeTop?: number;
  above?: ReactNode;
  corrected?: Corrected | undefined;
  /** The parcels around the last point. */
  parcels?: readonly Outline[] | undefined;
  /** Given from the start, even if empty: layers lie in the order in which they were added. */
  followed?: readonly (readonly LatLon[])[];
}) {
  const [moved, setMoved] = useState(false);
  const { first, last } = ends(stretches);
  const center: [number, number] | undefined = last && [last.lon, last.lat];
  const pieces = chunks(stretches);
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
      <BaseMap onMove={() => setMoved(true)} noticeTop={noticeTop} above={over}>
        {!center && ahead && (
          <Camera key="followed" initialViewState={{ bounds: ahead, padding }} />
        )}
        {center &&
          (live ? (
            <Camera
              key={`live-${id}`}
              initialViewState={{ center, zoom: 15 }}
              {...(!moved && { center, duration: 500 })}
            />
          ) : (
            <Camera
              key={`whole-${id}`}
              initialViewState={{ bounds: bounds(stretches.flat()), padding }}
            />
          ))}
        <Images images={SYMBOL_PNGS} />
        {center && live && <Probe center={center} />}
        {(live || followed) && <Parcels parcels={parcels} />}
        {followed && <FollowedLine stretches={followed} />}
        {pieces.length > MAX_SOURCES ? (
          <GeoJSONSource
            id={`track-${id}`}
            data={{
              type: 'MultiLineString',
              coordinates: pieces.map(({ points }) => toLineString(points).coordinates),
            }}
          >
            <Layer id={`track-${id}-line`} type="line" beforeId="leftOut-symbols" {...routeLine} />
          </GeoJSONSource>
        ) : (
          pieces.map(({ key, points }) => (
            <Line
              key={`${id}-${key}`}
              id={`track-${id}-${key}`}
              points={points}
              beforeId="leftOut-symbols"
            />
          ))
        )}
        {/*
         * Lines are added as the route grows, and on Android a new style adds all sources in any
         * order. So each layer names a neighbour, and those named are there even if empty.
         */}
        <GeoJSONSource id="leftOut" data={toMultiPoint(corrected?.leftOut ?? [])}>
          <Layer
            id="leftOut-symbols"
            type="symbol"
            beforeId="moved-symbols"
            layout={symbolLayouts.leftOut}
          />
        </GeoJSONSource>
        <GeoJSONSource id="moved" data={toMultiPoint(corrected?.moved ?? [])}>
          <Layer
            id="moved-symbols"
            type="symbol"
            beforeId="route-start"
            layout={symbolLayouts.moved}
          />
        </GeoJSONSource>
        <GeoJSONSource id="first" data={toMultiPoint(first ? [first] : [])}>
          <Layer id="route-start" type="symbol" layout={symbolLayouts.start} />
        </GeoJSONSource>
        {center && (
          <GeoJSONSource id="last" data={{ type: 'Point', coordinates: center }}>
            {live ? (
              positionCircles.map((layer, i) => (
                <Layer
                  key={layer.id}
                  afterId={positionCircles[i - 1]?.id ?? 'route-start'}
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
 * not report them as failed, and in the background it repeats failed ones.
 */
function useConnection() {
  useEffect(() => {
    const follow = () => NetworkManager.setConnected(AppState.currentState !== 'background');
    follow();
    const subscription = AppState.addEventListener('change', follow);
    return () => subscription.remove();
  }, []);
}

/** A map with its notice. `onMove` is called when somebody moves it by hand. */
export function BaseMap({
  children,
  onMove,
  noticeBottom,
  noticeTop,
  above,
  ...more
}: {
  children: ReactNode;
  onMove?: () => void;
  noticeBottom?: number;
  noticeTop?: number | undefined;
  above?: ReactNode;
} & Pick<MapProps, 'onPress' | 'onRegionDidChange' | 'touchPitch' | 'touchRotate'>) {
  const { style, state, givenUp, reports } = useMapStyle(uncached);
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
        {...more}
      >
        {children}
      </Map>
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

/** On the map even when it is empty: layers lie in the order in which they were added. */
function Parcels({ parcels = NONE }: { parcels: readonly Outline[] | undefined }) {
  const shapes = useMemo(() => parcelShapes(parcels), [parcels]);
  return (
    <GeoJSONSource id="parcels" data={shapes}>
      {parcelLayers('parcels').map((layer) => (
        <Layer key={layer.id} {...layer} />
      ))}
    </GeoJSONSource>
  );
}

const NONE: readonly Outline[] = [];

/** On the map even when it is empty, as the parcels. */
const FollowedLine = memo(function FollowedLine({
  stretches,
}: {
  stretches: readonly (readonly LatLon[])[];
}) {
  return (
    <GeoJSONSource id="followed" data={toLines(stretches)}>
      {followedLines.map((layer) => (
        <Layer key={layer.id} {...layer} />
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

/** Temporary: tells apart why images are missing on the emulator (#138). To be reverted. */
function Probe({ center: [lon, lat] }: { center: [number, number] }) {
  const at = (x: number): object => ({ 'icon-offset': [x, 60], 'icon-allow-overlap': true });
  const asset = SYMBOL_PNGS['route-end'] as unknown as string;
  return (
    <>
      <Images images={{ 'probe-data': PROBE }} />
      <GeoJSONSource id="probe" data={{ type: 'Point', coordinates: [lon, lat] }}>
        <Layer
          id="probe-circle"
          type="circle"
          paint={{ 'circle-radius': 8, 'circle-translate': [-90, 60] }}
        />
        <Layer id="probe-name" type="symbol" layout={{ 'icon-image': 'route-end', ...at(-45) }} />
        <Layer id="probe-asset" type="symbol" layout={{ 'icon-image': asset, ...at(0) }} />
        <Layer id="probe-data" type="symbol" layout={{ 'icon-image': 'probe-data', ...at(60) }} />
      </GeoJSONSource>
      <GeoJSONSource
        id="probe-dash"
        data={{
          type: 'LineString',
          coordinates: [
            [lon - 0.003, lat - 0.0015],
            [lon + 0.003, lat - 0.0015],
          ],
        }}
      >
        <Layer
          id="probe-dash"
          type="line"
          paint={{ 'line-width': 6, 'line-dasharray': [2, 2], 'line-color': '#000000' }}
        />
      </GeoJSONSource>
    </>
  );
}
const PROBE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAyUlEQVR4nO3PuxECMQxFUb8OtgYCAhIoAVUOJUBCQEAN28GixDswyAoU+MO+M2Mrk+YiDY4Brf1fwLIsk46jvh7dAcw6V1bAOaV00dcjAXBNHxhQmWCTAbv9Qf/6Xs+H/l8EDKiIARkDghiQMSCoaoBxzBXcKWBAgXHMFdwpYECBccwV3ClgQIFxzBXcKWBAgXHMFdwpYECBccwV3ClgQEUMyBgQxICMAUEMyIYP6IiAAW0JthAw6Tjp69FNA2adq5+A0TCgteED3m5cRkCAaH3AAAAAAElFTkSuQmCC';
