import { routeDistance, type LatLon } from '@mkfa/core';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Attribution } from './Attribution';
import { formatDistance } from './format';
import { RouteMap } from './RouteMap';
import { useUnits } from './units';
import { colours } from './colours';

export function RouteScreen({ route }: { route: readonly LatLon[] }) {
  const insets = useSafeAreaInsets();
  const units = useUnits();
  return (
    <View style={styles.screen}>
      <RouteMap route={route} />
      <Text style={[styles.distance, { top: insets.top + 12 }]}>
        {formatDistance(routeDistance(route), units)}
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
    backgroundColor: colours.white,
    color: colours.nearBlack,
    fontSize: 24,
    fontWeight: '600',
  },
  attribution: { position: 'absolute' },
});
