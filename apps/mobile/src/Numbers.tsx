import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { kilometres, spokenDuration, spokenKilometres } from './format';
import { formatDuration } from './record/elapsed';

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
  return (
    <View style={[styles.numbers, style]}>
      <Text accessibilityLabel={`Distance ${spokenKilometres(distance)}`} style={styles.number}>
        {kilometres(distance)}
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
  number: { color: 'black', fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
