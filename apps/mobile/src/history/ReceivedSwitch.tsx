import { StyleSheet, Switch, Text, View } from 'react-native';
import { count, formatDistance } from '../format';
import type { Shown } from '../record/read';
import { useUnits } from '../units';

const LABEL = 'Points as received';

/** Lets the map show the points as they were received, and says how many are corrected (ADR-1074). */
export function ReceivedSwitch({
  shown: { fixes, received, leftOut, moved },
  on,
  change,
}: {
  shown: Shown;
  on: boolean;
  change: (on: boolean) => void;
}) {
  const units = useUnits();
  return (
    <View style={styles.row}>
      <View style={styles.texts}>
        <Text style={styles.label}>{LABEL}</Text>
        <Text style={styles.note}>
          {on
            ? `${formatDistance(received.distance, units)}: ○ ${leftOut.length} left out, ● ${moved.length} moved`
            : `${leftOut.length + moved.length} of ${count(fixes, 'point')} corrected`}
        </Text>
      </View>
      <Switch
        accessibilityLabel={LABEL}
        value={on}
        onValueChange={change}
        trackColor={{ true: '#a61e4d' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  texts: { flexShrink: 1 },
  label: { color: 'black', fontSize: 16 },
  note: { color: '#495057', fontSize: 14 },
});
