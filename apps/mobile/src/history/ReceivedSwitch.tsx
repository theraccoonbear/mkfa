import { Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { count, formatDistance } from '../format';
import { useUnits } from '../units';
import type { View as RecordingView } from './view';
import { colours } from '../colours';

/**
 * Lets the map show the points as they were received, and says how many are corrected
 * (ADR-1074). It is there without any too, since the line is smoothed (ADR-1099).
 */
export function ReceivedSwitch({
  shown: { fixes, received, leftOut, moved },
  on,
  change,
}: {
  shown: RecordingView;
  on: boolean;
  change: (on: boolean) => void;
}) {
  const units = useUnits();
  const corrected = leftOut.length + moved.length;
  return (
    <View style={styles.row}>
      <View style={styles.texts}>
        <Text style={styles.label}>Points as received</Text>
        <Text style={styles.note}>
          {on
            ? `${formatDistance(received.distance, units)}: × ${leftOut.length} left out, ◆ ${moved.length} moved`
            : corrected > 0
              ? `${corrected} of ${count(fixes, 'point')} corrected`
              : 'The line is smoothed'}
        </Text>
      </View>
      <Switch
        accessibilityLabel="Show the points as received"
        value={on}
        onValueChange={change}
        trackColor={{ false: colours.switchOff, true: colours.raspberry }}
        thumbColor="white"
        {...(Platform.OS === 'web' && { activeThumbColor: colours.white })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  texts: { flexShrink: 1 },
  label: { color: colours.nearBlack, fontSize: 16 },
  note: { color: colours.gray, fontSize: 14 },
});
