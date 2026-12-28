import { StyleSheet, Text, View } from 'react-native';
import { colours } from '../colours';
import { formatDistance, spokenDistance, spokenDuration } from '../format';
import { rideLines } from '../mapStyle';
import { formatDuration } from '../record/elapsed';
import { useUnits } from '../units';
import type { Ride } from './view';

/** Says that a recording was made on foot only in parts, so that the rest has no KFA (ADR-1168). */
export function RidesCard({
  rides,
  of = 'recording',
}: {
  rides: readonly Ride[];
  /** A file can have several recordings. */
  of?: 'recording' | 'file';
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.text}>
        {rides.length === 1
          ? `A part of this ${of} was too fast for walking. It is shown as recorded and is not in the numbers on foot.`
          : `Parts of this ${of} were too fast for walking. They are shown as recorded and are not in the numbers on foot.`}
      </Text>
    </View>
  );
}

/** What was not made on foot, each with its own numbers, and how it looks on the map. */
export function RidesPanel({ rides }: { rides: readonly Ride[] }) {
  const units = useUnits();
  return (
    <View style={styles.panel}>
      {rides.map(({ track: { distance }, duration }, i) => (
        <View
          key={i}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`Not on foot: ${spokenDistance(distance, units)} in ${spokenDuration(duration)}, as recorded`}
          style={styles.row}
        >
          <View style={styles.edge}>
            <View style={styles.middle} />
          </View>
          <Text style={styles.ride}>
            Not on foot: {formatDistance(distance, units)} in {formatDuration(duration)}, as
            recorded
          </Text>
        </View>
      ))}
      <Text style={styles.note}>On the map this is the white line with dark edges.</Text>
    </View>
  );
}

const [edge, middle] = rideLines;

const styles = StyleSheet.create({
  card: { padding: 12, borderRadius: 8, backgroundColor: colours.topoPaper },
  text: { color: colours.nearBlack, fontSize: 15 },
  panel: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  edge: {
    width: 32,
    height: edge.paint['line-width'],
    justifyContent: 'center',
    backgroundColor: edge.paint['line-color'],
  },
  middle: {
    height: middle.paint['line-width'],
    backgroundColor: middle.paint['line-color'],
  },
  ride: { flex: 1, color: colours.nearBlack, fontSize: 16 },
  note: { color: colours.gray, fontSize: 14 },
});
