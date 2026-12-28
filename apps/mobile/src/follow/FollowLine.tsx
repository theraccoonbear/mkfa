import type { Progress } from '@mkfa/core';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDistance, formatRadius, spokenDistance } from '../format';
import { useUnits, type Units } from '../units';
import { stopFollowing, type Followed } from './followed';
import { colours } from '../colours';

/** One line in the panel of the recorder: how far it still is, and the way to stop following. */
export function FollowLine({
  followed,
  progress,
}: {
  /** Undefined while the route is being read. */
  followed: Followed | undefined;
  progress: Progress | undefined;
}) {
  const units = useUnits();
  const say = (distance: typeof formatDistance | typeof spokenDistance) =>
    followed ? describe(followed, progress, units, distance) : 'Reading the route…';
  return (
    <View style={styles.row}>
      <Text accessibilityLabel={say(spokenDistance)} style={styles.line}>
        {say(formatDistance)}
      </Text>
      <Pressable accessibilityRole="button" style={styles.stop} onPress={stopFollowing}>
        <Text style={styles.stopText}>Stop following</Text>
      </Pressable>
    </View>
  );
}

function describe(
  { route }: Followed,
  progress: Progress | undefined,
  units: Units,
  distance: (metres: number, units: Units) => string,
): string {
  if (!progress) return `Route of ${distance(route.length, units)}`;
  if (progress.status === 'away') {
    return `${formatRadius(progress.metres, units)} from the route`;
  }
  return `${distance(progress.left, units)} ${progress.toStart ? 'to the start' : 'left'}`;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flex: 1, color: colours.nearBlack, fontSize: 18, fontWeight: '600' },
  stop: { minHeight: 48, justifyContent: 'center' },
  stopText: { color: colours.raspberry, fontSize: 15, fontWeight: '600' },
});
