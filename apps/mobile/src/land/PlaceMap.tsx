import {
  Camera,
  GeoJSONSource,
  Layer,
  type CameraRef,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { readMapPlace, type MapPlace } from '@mkfa/core/saved-places';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BaseMap } from '../RouteMap';
import { lastPlace, OVERVIEW, rememberPlace } from './lastPlace';
import type { Size } from './parcelView';
import type { Position } from './position';
import { placeLayers, placeShapes } from './shapes';
import { useView, type Stage } from './useView';

/** How far beside a finger a named place still counts as tapped, in points of the screen. */
const REACH = 16;

/** PlaceMap.web.tsx for the apps, where MapLibre itself tells a tap from a double tap. */
export function PlaceMap({
  place,
  position,
  parcels,
  choose,
  chooseNamed,
  hold,
}: {
  place: LatLon | undefined;
  position: Position | undefined;
  parcels: readonly Outline[];
  choose: (place: LatLon) => void;
  /** Called for a tap on a named place, and then `choose` is not. Without it nothing is looked up. */
  chooseNamed?: ((place: MapPlace) => void) | undefined;
  /** A point that is held. */
  hold?: ((place: LatLon) => void) | undefined;
}) {
  const map = useRef<MapRef>(null);
  const taps = useRef(0);
  /** What is drawn there already: nothing is asked of a server. */
  const namedAt = async ([x, y]: readonly [number, number], at: LatLon) => {
    const around: [[number, number], [number, number]] = [
      [x - REACH, y - REACH],
      [x + REACH, y + REACH],
    ];
    const drawn = await map.current?.queryRenderedFeatures(around).catch(() => undefined);
    return drawn && readMapPlace(drawn as Parameters<typeof readMapPlace>[0], at);
  };
  const camera = useRef<CameraRef>(null);
  const size = useRef<Size>(undefined);
  const [first] = useState(lastPlace);
  const view = useRef(first);
  const stage = useRef<Stage>({
    size: () => size.current,
    view: () => view.current,
    go(next, animated) {
      view.current = next;
      const { lat, lon, zoom } = next;
      const options = { center: [lon, lat] as [number, number], zoom };
      if (animated) camera.current?.easeTo(options);
      else camera.current?.jumpTo(options);
    },
  });
  const { byHand } = useView(stage, place, position, parcels);
  const shapes = useMemo(() => placeShapes(place, position, parcels), [place, position, parcels]);
  return (
    <View
      style={StyleSheet.absoluteFill}
      testID="place-map"
      onLayout={({ nativeEvent }) => {
        size.current = nativeEvent.layout;
      }}
    >
      <BaseMap
        onMove={byHand}
        empty={!place && !position && parcels.length === 0}
        map={map}
        onPress={({ nativeEvent }) => {
          const [lon, lat] = nativeEvent.lngLat;
          const tap = ++taps.current;
          if (!chooseNamed) return choose({ lat, lon });
          void namedAt(nativeEvent.point, { lat, lon }).then((named) => {
            if (tap !== taps.current) return;
            if (named) chooseNamed(named);
            else choose({ lat, lon });
          });
        }}
        onLongPress={({ nativeEvent }) => {
          const [lon, lat] = nativeEvent.lngLat;
          taps.current++;
          hold?.({ lat, lon });
        }}
        onRegionDidChange={({ nativeEvent }) => {
          const { center, zoom, userInteraction } = nativeEvent;
          view.current = { lat: center[1], lon: center[0], zoom };
          if (userInteraction) rememberPlace(view.current);
        }}
        // North stays up, also when two fingers slip: `viewFor` counts on it.
        touchRotate={false}
        touchPitch={false}
        centre={first}
      >
        <Start camera={camera} view={view} />
        <GeoJSONSource id="places" data={shapes}>
          {placeLayers('places').map((layer) => (
            <Layer key={layer.id} {...layer} />
          ))}
        </GeoJSONSource>
      </BaseMap>
    </View>
  );
}

/** Apart, because the map can be created anew and then has to begin where it was. */
function Start({
  camera,
  view,
}: {
  camera: React.RefObject<CameraRef | null>;
  view: React.RefObject<ReturnType<typeof lastPlace>>;
}) {
  const [initial] = useState(() => {
    if (!view.current) return { bounds: OVERVIEW };
    const { lat, lon, zoom } = view.current;
    return { center: [lon, lat] as [number, number], zoom };
  });
  return <Camera ref={camera} initialViewState={initial} />;
}
