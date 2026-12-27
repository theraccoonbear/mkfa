import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { formatDistance, spokenDistance, spokenDuration } from './format';
import { formatDuration } from './record/elapsed';
import { useUnits } from './units';
import { colours } from './colours';

/** Distance and duration of a recording, in large figures. */
export function Numbers({
  distance,
  duration,
  style,
}: {
  distance: number;
  duration: number;
  style?: StyleProp<ViewStyle>;
}) {
  const units = useUnits();
  return (
    <View style={[styles.numbers, style]}>
      <Text
        accessibilityLabel={`Distance ${spokenDistance(distance, units)}`}
        style={styles.number}
      >
        {formatDistance(distance, units)}
      </Text>
      <Text accessibilityLabel={`Duration ${spokenDuration(duration)}`} style={styles.number}>
        {formatDuration(duration)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  numbers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 24,
  },
  number: {
    color: colours.nearBlack,
    fontSize: 24,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
