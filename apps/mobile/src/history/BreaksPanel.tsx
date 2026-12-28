import type { Break } from '@mkfa/core';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';
import { lengthOfTime, timeOfDay } from '../format';
import { Icon, type IconName } from '../Icon';
import { reasonOf } from './reason';
import type { Breaks } from './useBreaks';

const ICONS: Record<Break['kind'], IconName> = {
  gap: 'no_signal',
  pause: 'pause',
  interruption: 'stop',
};
const TITLES: Record<Break['kind'], string> = {
  gap: 'No position received',
  pause: 'Paused',
  interruption: 'Recording interrupted',
};

/** Where the recording has no line, and why, as far as that is known (ADR-1160). */
export function BreaksPanel({
  breaks: { listed, gaps, missing, events, showAll },
  startedAt,
  inParts,
}: {
  breaks: Breaks;
  startedAt: number;
  /** The duration is that on foot, and the list is that of the whole recording. */
  inParts: boolean;
}) {
  if (listed.length === 0) return null;
  const listedGaps = listed.filter(({ kind }) => kind === 'gap').length;
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>
        Gaps and pauses
      </Text>
      {missing > 0 && (
        <Text style={styles.note}>
          {inParts ? 'On foot without' : 'Without'} a position for {lengthOfTime(missing)} in all:
          that is in the duration, but the way during it is not in the distance. On the map a ring
          marks both ends of such a part.
        </Text>
      )}
      {missing === 0 && listedGaps > 0 && (
        <Text style={styles.note}>
          The way during a gap is in no distance. On the map a ring marks both ends of it.
        </Text>
      )}
      {listed.map((one, i) => (
        <Row key={i} one={one} events={events} startedAt={startedAt} />
      ))}
      {listedGaps < gaps && (
        <>
          <Text style={styles.note}>
            These are the {listedGaps} longest of {gaps} gaps, here and on the map.
          </Text>
          <Button label={`Show all ${gaps} gaps`} onPress={showAll} plain />
        </>
      )}
    </View>
  );
}

function Row({
  one,
  events,
  startedAt,
}: {
  one: Break;
  events: Breaks['events'];
  startedAt: number;
}) {
  const { kind, from, to } = one;
  // Until the events are read, nothing is said about the reason.
  const reason = kind === 'pause' || events === undefined ? undefined : reasonOf(one, events);
  const title = reason?.notSaved ? 'No position saved' : TITLES[kind];
  const when = `${timeOfDay(from, startedAt)}, for ${lengthOfTime(to - from)}`;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={[`${title}, ${when}`, reason?.text].filter(Boolean).join('. ')}
      style={styles.row}
    >
      <Icon name={ICONS[kind]} colour={colours.gray} />
      <View style={styles.texts}>
        <Text style={styles.name}>{title}</Text>
        <Text style={styles.text}>{when}</Text>
        {reason && <Text style={styles.text}>{reason.text}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 8 },
  title: { marginTop: 8, color: colours.nearBlack, fontSize: 18, fontWeight: '600' },
  note: { color: colours.gray, fontSize: 14 },
  row: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colours.lightContour,
  },
  texts: { flex: 1, gap: 2 },
  name: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
});
