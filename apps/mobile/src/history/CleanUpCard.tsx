import { REST_SPEED, type CleanUp, type Worst } from '@mkfa/core';
import { StyleSheet, Text, View } from 'react-native';
import { colours } from '../colours';
import {
  count,
  formatHighSpeed,
  formatRadius,
  formatSpeed,
  lengthOfTime,
  spokenHighSpeed,
  spokenRadius,
  spokenSpeed,
  timeOfDay,
  wholeGravities,
} from '../format';
import { useUnits, type Units } from '../units';
import { Title } from './StatisticsPanel';

/** What KFA took out of a route on foot, in a light tone (ADR-1153). It names no place. */
export function CleanUpCard({
  found,
  startedAt,
}: {
  found: CleanUp;
  /** Of the recording: another day is named. */
  startedAt: number;
}) {
  const units = useUnits();
  const shown = sentences(found, startedAt, units, SHOWN);
  const spoken = sentences(found, startedAt, units, SPOKEN);
  return (
    <View style={styles.card}>
      <Title>What KFA cleaned up</Title>
      <Text style={styles.lead}>Impressive, if we had believed your GPS.</Text>
      {shown.map((sentence, i) => (
        <Text key={i} accessibilityLabel={spoken[i]} style={styles.text}>
          {sentence}
        </Text>
      ))}
      <Text style={styles.note}>Smaller corrections are not counted here.</Text>
    </View>
  );
}

interface Wording {
  readonly length: (metres: number, units: Units) => string;
  readonly pace: (speed: number, units: Units) => string;
  readonly high: (speed: number, units: Units) => string;
  readonly gravities: (whole: string) => string;
}
const SHOWN: Wording = {
  length: formatRadius,
  pace: formatSpeed,
  high: formatHighSpeed,
  gravities: (whole) => `${whole} g`,
};
/** A screen reader would take the units for other words. */
const SPOKEN: Wording = {
  length: spokenRadius,
  pace: spokenSpeed,
  high: spokenHighSpeed,
  gravities: (whole) => `${whole} times the force of gravity`,
};

/** Metres per second up to which it is called walking: between a walk and a run. */
const WALK = 2.2;

function sentences(
  { points, distance, worst }: CleanUp,
  startedAt: number,
  units: Units,
  { length, pace, high, gravities }: Wording,
): string[] {
  const { before, after, gentlest } = worst;
  const at = `At ${timeOfDay(worst.since, startedAt)}`;
  const claimed = `your GPS claimed ${length(worst.metres, units)} in ${seconds(worst)}: ${high(worst.speed, units)}.`;
  const doing = (speed: number, again = '') => {
    const what = activity(speed);
    return what === STILL ? `${what}${again}` : `${what}${again} at ${pace(speed, units)}`;
  };
  const again = before !== undefined && after !== undefined && activity(before) === activity(after);
  return [
    before === undefined ? `${at} ${claimed}` : `${at} you were ${doing(before)}. Then ${claimed}`,
    gentlest &&
      'Starting and ending that at your own pace, even the gentlest way peaks at ' +
        high(gentlest.peak, units) +
        (gentlest.gravities >= 1
          ? ` and pulls at least ${gravities(wholeGravities(gentlest.gravities))}.`
          : '.'),
    after !== undefined &&
      `${lengthOfTime(worst.lasting)} after it began, you were ${doing(after, again ? ' again' : '')}.`,
    `KFA, the clean-up for routes on foot, took out ${count(points, 'impossible point')}` +
      (distance >= 1 ? `, and ${length(distance, units)} that never happened.` : '.'),
  ].filter((sentence) => typeof sentence === 'string');
}

const STILL = 'standing still';
const activity = (speed: number) =>
  speed <= REST_SPEED ? STILL : speed <= WALK ? 'walking' : 'moving';

/** With a tenth where that matters. */
function seconds({ seconds: exact }: Worst): string {
  const whole = Math.round(exact);
  return Math.abs(exact - whole) < 0.05 ? count(whole, 'second') : `${exact.toFixed(1)} seconds`;
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 12, borderRadius: 8, backgroundColor: colours.topoPaper },
  lead: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
  note: { color: colours.gray, fontSize: 14 },
});
