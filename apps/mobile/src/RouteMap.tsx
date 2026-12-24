import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import type { LatLon } from '@mkfa/core';
import { memo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { bounds, toLineString } from './geo';
import { MAP_STYLE_URL } from './mapStyle';

const padding = { top: 96, right: 48, bottom: 96, left: 48 };
/** Points per source: only the source that grows is sent to the map again. */
const CHUNK = 500;

/**
 * The only file that imports MapLibre Native, so that a web build can supply
 * RouteMap.web.tsx beside it. The credit is drawn by Attribution.
 */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  return (
    <BaseMap>
      <Camera initialViewState={{ bounds: bounds(route), padding }} />
      <Line id="route" points={route} />
    </BaseMap>
  );
}

/**
 * A recording, with nothing drawn between its stretches. While `live` the map
 * follows the last point until it is moved by hand; otherwise it shows the
 * whole recording. `id` tells recordings apart.
 */
export function TrackMap({
  stretches,
  live,
  id,
}: {
  stretches: readonly (readonly LatLon[])[];
  live: boolean;
  id: number | undefined;
}) {
  const [moved, setMoved] = useState(false);
  const last = stretches.at(-1)?.at(-1);
  const center: [number, number] | undefined = last && [last.lon, last.lat];
  return (
    <>
      <BaseMap onMove={() => setMoved(true)}>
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
        {chunks(stretches).map(({ key, points }) => (
          <Line key={`${id}-${key}`} id={`track-${id}-${key}`} points={points} />
        ))}
        {center && (
          <GeoJSONSource id="last" data={{ type: 'Point', coordinates: center }}>
            <Layer
              id="last-point"
              type="circle"
              paint={{
                'circle-radius': 7,
                'circle-color': '#d6336c',
                'circle-stroke-color': 'white',
                'circle-stroke-width': 2,
              }}
            />
          </GeoJSONSource>
        )}
      </BaseMap>
      {live && moved && (
        <Pressable accessibilityRole="button" style={styles.follow} onPress={() => setMoved(false)}>
          <Text style={styles.followText}>Follow</Text>
        </Pressable>
      )}
    </>
  );
}

function BaseMap({ children, onMove }: { children: ReactNode; onMove?: () => void }) {
  return (
    <Map
      // With the default surface, views that appear later stay hidden behind the map.
      androidView="texture"
      style={StyleSheet.absoluteFill}
      mapStyle={MAP_STYLE_URL}
      attribution={false}
      logo={false}
      testID="map"
      onRegionWillChange={(event) => {
        if (event.nativeEvent.userInteraction) onMove?.();
      }}
    >
      {children}
    </Map>
  );
}

/** Points are only ever added, so an equal number of them means no change. */
const Line = memo(
  function Line({ id, points }: { id: string; points: readonly LatLon[] }) {
    return (
      <GeoJSONSource id={id} data={toLineString(points)}>
        <Layer
          id={`${id}-line`}
          type="line"
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          paint={{ 'line-color': '#d6336c', 'line-width': 5 }}
        />
      </GeoJSONSource>
    );
  },
  (a, b) => a.id === b.id && a.points.length === b.points.length,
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
