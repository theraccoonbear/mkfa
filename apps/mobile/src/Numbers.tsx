import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { formatDistance, spokenDistance, spokenDuration } from './format';
import { formatDuration } from './record/elapsed';
import { useUnits } from './units';
import { colours } from './colours';
import { Icon } from './Icon';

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
      <View style={styles.figure}>
        <Icon name="distance" colour={colours.gray} />
        <Text
          accessibilityLabel={`Distance ${spokenDistance(distance, units)}`}
          style={styles.number}
        >
          {formatDistance(distance, units)}
        </Text>
      </View>
      <View style={styles.figure}>
        <Icon name="time" colour={colours.gray} />
        <Text accessibilityLabel={`Duration ${spokenDuration(duration)}`} style={styles.number}>
          {formatDuration(duration)}
        </Text>
      </View>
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
  figure: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: {
    color: colours.nearBlack,
    fontSize: 24,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
