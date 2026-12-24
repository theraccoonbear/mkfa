import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import type { LatLon } from '@mkfa/core';
import { StyleSheet } from 'react-native';
import { bounds, toLineString } from './geo';
import { MAP_STYLE_URL, routeLine, routePadding } from './mapStyle';

/**
 * The only file that imports MapLibre Native; the browser build takes
 * RouteMap.web.tsx instead. The credit is drawn by Attribution.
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
      <Camera initialViewState={{ bounds: bounds(route), padding: routePadding }} />
      <GeoJSONSource id="route" data={toLineString(route)}>
        <Layer id="route-line" type="line" {...routeLine} />
      </GeoJSONSource>
    </Map>
  );
}
