import { StyleSheet, Text, View } from 'react-native';
import { kilometres, spokenDuration, spokenKilometres } from './format';
import { formatDuration } from './record/elapsed';

/** Distance and duration over the top of a map. */
export function Numbers({
  distance,
  duration,
  top,
}: {
  distance: number;
  duration: number;
  top: number;
}) {
  return (
    <View style={[styles.numbers, { top }]}>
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
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '94%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 24,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'white',
  },
  number: { color: 'black', fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
