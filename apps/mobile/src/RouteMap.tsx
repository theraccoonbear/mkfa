import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import type { LatLon } from '@mkfa/core';
import { StyleSheet } from 'react-native';
import { bounds, toLineString } from './geo';
import { MAP_STYLE_URL } from './mapStyle';

const padding = { top: 96, right: 48, bottom: 96, left: 48 };

/**
 * The only file that imports MapLibre Native, so that a web build can supply
 * RouteMap.web.tsx beside it. The credit is drawn by Attribution.
 */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  return (
    <Map
      style={StyleSheet.absoluteFill}
      mapStyle={MAP_STYLE_URL}
      attribution={false}
      logo={false}
      testID="map"
    >
      <Camera initialViewState={{ bounds: bounds(route), padding }} />
      <GeoJSONSource id="route" data={toLineString(route)}>
        <Layer
          id="route-line"
          type="line"
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          paint={{ 'line-color': '#d6336c', 'line-width': 5 }}
        />
      </GeoJSONSource>
    </Map>
  );
}
