import { StyleSheet, Text, View } from 'react-native';
import { colours } from '../colours';

/** Says why a recording is shown as received, when no route could be worked out (ADR-1178). */
export function UnreliableNotice() {
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.lead}>
        No reliable route could be worked out.
      </Text>
      <Text style={styles.text}>
        Most of the received positions do not fit any route on foot, as happens with bad reception
        or in a vehicle. The points are shown as received. With bad reception their distance is much
        too long, so there are no further statistics.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 4, padding: 12, borderRadius: 8, backgroundColor: colours.topoPaper },
  lead: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
});
