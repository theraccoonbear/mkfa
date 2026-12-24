import { routeDistance, type LatLon } from '@mkfa/core';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Attribution } from './Attribution';
import { RouteMap } from './RouteMap';

export function RouteScreen({ route }: { route: readonly LatLon[] }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <RouteMap route={route} />
      <Text style={[styles.distance, { top: insets.top + 12 }]}>
        {(routeDistance(route) / 1000).toFixed(2)} km
      </Text>
      <View style={[styles.attribution, { bottom: insets.bottom, right: insets.right }]}>
        <Attribution />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  distance: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'white',
    color: 'black',
    fontSize: 24,
    fontWeight: '600',
  },
  attribution: { position: 'absolute' },
});
