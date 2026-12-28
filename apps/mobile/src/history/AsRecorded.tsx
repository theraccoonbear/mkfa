import { highestSpeed, MAX_GAP_MS, type Track, type Travel } from '@mkfa/core';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Fix } from '../../modules/recorder';
import { colours } from '../colours';
import { formatSpeed, spokenDuration, spokenSpeed } from '../format';
import { useUnits } from '../units';
import { MISSING_MS, Title, Value } from './StatisticsPanel';

/** Says that a recording was not made on foot, so that it is shown without KFA (ADR-1168). */
export function AsRecordedCard({
  travel: { fast },
  chosen,
}: {
  travel: Travel;
  /** The user wants it so, whatever was found. */
  chosen: boolean;
}) {
  if (chosen) {
    return (
      <View style={styles.card}>
        <Text style={styles.lead}>Shown as recorded.</Text>
        <Text style={styles.text}>
          You chose this, so the clean-up for routes on foot was not used.
        </Text>
      </View>
    );
  }
  if (fast.some(({ muchTooFast }) => muchTooFast)) {
    return (
      <View style={styles.card}>
        <Text style={styles.lead}>
          Either you were hiking with a jetpack or you got caught in a tornado. KFA not possible.
        </Text>
        <Text style={styles.text}>
          This recording is too fast for walking, so it is shown as recorded. KFA is the clean-up
          for routes on foot.
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Text style={styles.lead}>Shown as recorded.</Text>
      <Text style={styles.text}>
        This was faster than walking or running, so the clean-up for routes on foot was not used.
      </Text>
    </View>
  );
}

/** What can be said of such a recording, below its distance and duration. */
export function AsRecordedPanel({
  track,
  duration,
  listed,
}: {
  /** As received. */
  track: Track<Fix>;
  /** Milliseconds, pauses left out. */
  duration: number;
  /** Milliseconds without a position that BreaksPanel has told of already. */
  listed: number;
}) {
  const units = useUnits();
  const highest = useMemo(() => highestSpeed(track), [track]);
  const average = duration > 0 ? (track.distance * 1000) / duration : 0;
  const connected = track.stretches.reduce(
    (sum, stretch) => sum + (stretch.at(-1)?.time ?? 0) - (stretch[0]?.time ?? 0),
    0,
  );
  const missing = duration - connected;
  return (
    <View style={styles.panel}>
      <Title>As recorded, not cleaned up</Title>
      <View style={styles.values}>
        <Value
          label="Average"
          shown={formatSpeed(average, units)}
          spoken={spokenSpeed(average, units)}
        />
        {highest !== undefined && (
          <Value
            label="Highest"
            shown={formatSpeed(highest, units)}
            spoken={spokenSpeed(highest, units)}
          />
        )}
      </View>
      <Text style={styles.note}>
        Average is the distance over the duration, without pauses.
        {highest !== undefined && ' Highest is what the receiver measured over 10 seconds.'}
      </Text>
      {missing >= MISSING_MS && (
        <Text style={styles.note}>
          {missingTime(missing, listed)} so the distance is incomplete and the average too low.
        </Text>
      )}
    </View>
  );
}

/** Names only the time that is not listed, so that none is told twice (ADR-1160). */
function missingTime(missing: number, listed: number): string {
  if (listed === 0) {
    return (
      `For ${spokenDuration(missing)} there was no position, or the next one came after more than ` +
      `${MAX_GAP_MS / 1000} seconds. That time adds no distance,`
    );
  }
  const others = missing - listed;
  return others < MISSING_MS
    ? 'The time without a position adds no distance,'
    : `There was no position for another ${spokenDuration(others)}. None of that time adds distance,`;
}

const styles = StyleSheet.create({
  card: { gap: 4, padding: 12, borderRadius: 8, backgroundColor: colours.topoPaper },
  lead: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
  panel: { gap: 12 },
  values: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 8 },
  note: { color: colours.gray, fontSize: 14 },
});
