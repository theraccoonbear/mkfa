import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../Button';
import { RouteScreen } from '../RouteScreen';
import { syntheticRoute } from '../syntheticRoute';
import { colours } from '../colours';

/** Shown where there is no native recorder: the browser, and iOS until M6. */
export function RecordingUnavailable({ openRecordings }: { openRecordings: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <RouteScreen route={syntheticRoute} />
      <Text style={[styles.notice, { top: insets.top + 68 }]}>
        Recording is not available here. This is a made-up example route.
      </Text>
      <View style={[styles.button, { bottom: insets.bottom + 36 }]}>
        <Button label="Recordings" onPress={openRecordings} plain />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  notice: {
    position: 'absolute',
    alignSelf: 'center',
    marginHorizontal: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colours.white,
    color: colours.nearBlack,
    fontSize: 14,
  },
  button: { position: 'absolute', alignSelf: 'center' },
});
