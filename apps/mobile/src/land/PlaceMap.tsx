import {
  Camera,
  GeoJSONSource,
  Layer,
  type CameraRef,
  type GeoJSONSourceRef,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import { distance, type LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { readMapPlace, type Box, type MapPlace } from '@mkfa/core/saved-places';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { bounds } from '../geo';
import { BaseMap } from '../RouteMap';
import { lastPlace, OVERVIEW, rememberPlace } from './lastPlace';
import { boxOf, viewOf, type Size } from './parcelView';
import type { Position } from './position';
import { placeLayers, placeShapes, savedLayers } from './shapes';
import { useView, type Stage } from './useView';

/** How far beside a finger a named place still counts as tapped, in points of the screen. */
const REACH = 16;
/** The same beside the symbol of a saved place, which is larger than a dot. */
const SAVED_REACH = { top: 12, right: 12, bottom: 12, left: 12 };
/** Places closer together than this, in points of the screen, are one group. */
const GROUP_RADIUS = 36;
/** Further in no groups are made: what lies on the same point is opened together. */
const GROUP_MAX_ZOOM = 16;
/** How much the buttons and the bar cover at the top of the map, in points. */
const COVERED = 127;
/** The same for a single place, which otherwise lies under the notice about a missing map. */
const COVERED_FOR_ONE = 72;
/** Around the places shown, for their symbols. */
const MARGIN = 24;
/** As close as the map goes for a single place. */
const SHOW_ZOOM = 14;
const NONE: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** PlaceMap.web.tsx for the apps, where MapLibre itself tells a tap from a double tap. */
export function PlaceMap({
  place,
  position,
  parcels,
  choose,
  chooseNamed,
  hold,
  saved = NONE,
  openSaved,
  show,
  onArea,
}: {
  place: LatLon | undefined;
  position: Position | undefined;
  parcels: readonly Outline[];
  choose: (place: LatLon) => void;
  /** Called for a tap on a named place, and then `choose` is not. Without it nothing is looked up. */
  chooseNamed?: ((place: MapPlace) => void) | undefined;
  /** A point that is held. */
  hold?: ((place: LatLon) => void) | undefined;
  /** Saved places, as `savedShapes` makes them. */
  saved?: GeoJSON.FeatureCollection | undefined;
  /** Called with the ids of those under a finger, the nearest first. Then nothing else is called. */
  openSaved?: ((ids: readonly number[]) => void) | undefined;
  /** Points to move to. Others, or the same in a new array, move the map again. */
  show?: readonly LatLon[] | undefined;
  /** What the map shows, whenever it stops. */
  onArea?: ((area: Box) => void) | undefined;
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
  const savedSource = useRef<GeoJSONSourceRef>(null);
  const tapSaved = async (features: readonly GeoJSON.Feature[], at: LatLon) => {
    const tap = ++taps.current;
    const { group, ids } = readTapped(features, at);
    if (!group) return openSaved?.(ids);
    const zoom = await savedSource.current
      ?.getClusterExpansionZoom(group.id)
      .catch(() => undefined);
    if (tap !== taps.current || !view.current) return;
    byHand();
    const next = { ...group.at, zoom: zoom ?? view.current.zoom + 2 };
    stage.current.go(next, true);
    rememberPlace(next);
  };
  useEffect(() => {
    if (!show || show.length === 0 || !size.current) return;
    const { width, height } = size.current;
    const covered = show.length > 1 ? COVERED : COVERED_FOR_ONE;
    // A map can be lower than that, as on a divided screen.
    const free = { width, height: Math.max(height - covered, 2 * MARGIN + 48) };
    const view = viewOf(bounds(show), free, MARGIN, SHOW_ZOOM);
    // Further north by half of what is covered, so that the places lie in the middle of the rest.
    const [, , , lat] = boxOf(view, { width, height: covered });
    const next = { ...view, lat };
    stage.current.go(next, false);
    rememberPlace(next);
  }, [show]);
  const shapes = useMemo(() => placeShapes(place, position, parcels), [place, position, parcels]);
  return (
    <View
      style={StyleSheet.absoluteFill}
      testID="place-map"
      onLayout={({ nativeEvent }) => {
        size.current = nativeEvent.layout;
        // MapLibre says what is shown only once it has moved.
        if (view.current) onArea?.(boxOf(view.current, nativeEvent.layout));
      }}
    >
      <BaseMap
        onMove={byHand}
        empty={!place && !position && parcels.length === 0 && saved.features.length === 0}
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
          const { center, zoom, userInteraction, bounds: area } = nativeEvent;
          onArea?.(area);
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
        {/* There even when it is empty. Each layer names the one above it (ADR-1139). */}
        <GeoJSONSource
          ref={savedSource}
          id="saved"
          data={saved}
          cluster
          clusterRadius={GROUP_RADIUS}
          clusterMaxZoom={GROUP_MAX_ZOOM}
          hitbox={SAVED_REACH}
          onPress={(event) => {
            // It would go on to the map, which asks about the land.
            event.stopPropagation();
            const { features, lngLat } = event.nativeEvent;
            void tapSaved(features, { lat: lngLat[1], lon: lngLat[0] });
          }}
        >
          {savedLayers.map((layer, i) => (
            <Layer key={layer.id} beforeId={savedLayers[i + 1]?.id ?? 'accuracy'} {...layer} />
          ))}
        </GeoJSONSource>
      </BaseMap>
    </View>
  );
}

/** The group at a point, or the places there if the nearest is none. The nearest come first. */
function readTapped(features: readonly GeoJSON.Feature[], from: LatLon) {
  const near = features
    .flatMap(({ geometry, properties }) => {
      if (geometry.type !== 'Point') return [];
      const [lon = 0, lat = 0] = geometry.coordinates;
      const { cluster_id: group, place } = (properties ?? {}) as Record<string, unknown>;
      return [{ at: { lat, lon }, metres: distance(from, { lat, lon }), group, place }];
    })
    .sort((a, b) => a.metres - b.metres);
  const [first] = near;
  if (typeof first?.group === 'number')
    return { group: { id: first.group, at: first.at }, ids: [] };
  const ids = near.flatMap(({ place }) => (typeof place === 'number' ? [place] : []));
  return { ids: [...new Set(ids)] };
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
