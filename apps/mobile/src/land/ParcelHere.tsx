import type { LatLon } from '@mkfa/core';
import type { Outline } from '@mkfa/core/land';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { RecorderState } from '../../modules/recorder';
import { Button } from '../Button';
import { readSetting, writeSetting } from '../setting';
import { useUnits } from '../units';
import { describeHere } from './describeHere';
import { ParcelFollower, type Fix, type Here, type Parcels } from './parcelFollower';
import { outlinesOf } from './parcelView';
import { parcelSources } from './sources';
import { colours } from '../colours';

const SETTING = 'land-while-recording';

const SENT =
  'While you record, your position is sent now and then, such as when you come onto another parcel, ' +
  'to the parcel service of Wisconsin, hosted by Esri, or of the Metropolitan Council or MnGeo in ' +
  'Minnesota. The recording itself is sent nowhere. Boundaries are approximate. Parcels: Wisconsin ' +
  'Land Information Program; MetroGIS and the Metropolitan Council; MnGeo and the counties.';

interface ParcelHere {
  readonly on: boolean;
  readonly turn: (on: boolean) => void;
  readonly here: Here | undefined;
  readonly outlines: readonly Outline[] | undefined;
}

async function ask(place: LatLon): Promise<Parcels> {
  const covering = parcelSources.filter(({ source }) => source.covers(place));
  const answers = (await Promise.all(covering.map(({ lookup }) => lookup(place)))).flat();
  const records = answers.flatMap((answer) => (answer.status === 'match' ? answer.records : []));
  const failed = answers.filter((answer) => answer.status === 'failed');
  const nothing = failed.some(({ offline }) => offline) ? 'offline' : 'failed';
  return {
    status: records.length > 0 ? 'parcel' : failed.length > 0 ? nothing : 'none',
    names: [...new Set(records.flatMap(({ owner }) => owner?.names ?? []))],
    withheld: records.some(({ owner }) => owner?.withheld),
    outlines: outlinesOf({ status: 'asked', answers }),
  };
}

/** The parcel at the last fix of a running recording, once that has been switched on. */
export function useParcelHere(fix: Fix | undefined, now: number): ParcelHere {
  const [on, setOn] = useState(() => readSetting(SETTING) === 'on');
  const [here, setHere] = useState<Here>();
  const [answers, setAnswers] = useState(0);
  const [follower] = useState(() => new ParcelFollower(ask, () => setAnswers((n) => n + 1)));
  useEffect(() => {
    setHere(on && fix ? follower.at(fix, now) : undefined);
  }, [on, fix, now, answers, follower]);
  const turn = (next: boolean) => {
    writeSetting(SETTING, next ? 'on' : 'off');
    setOn(next);
  };
  return { on, turn, here, outlines: here && 'outlines' in here ? here.outlines : undefined };
}

/** One line in the panel of the recorder, with the way to switch it on and off. */
export function ParcelLine({
  parcel,
  status,
  accuracy,
}: {
  parcel: ParcelHere;
  status: RecorderState['status'];
  accuracy: number;
}) {
  const units = useUnits();
  const [explained, setExplained] = useState(false);
  const { on, turn, here } = parcel;
  const choose = (next: boolean) => {
    setExplained(false);
    turn(next);
  };
  if (on) {
    const idle = `Shows whose land you are on. ${SENT}`;
    return (
      <View style={styles.row}>
        <Text style={status === 'recording' ? styles.line : styles.text}>
          {here ? describeHere(here, accuracy, units) : status === 'idle' ? idle : ''}
        </Text>
        <Switch on label="Hide" onPress={() => choose(false)} />
      </View>
    );
  }
  if (!explained) {
    return <Switch on={false} label="Show whose land I am on" onPress={() => setExplained(true)} />;
  }
  return (
    <>
      <Text style={styles.sent}>{SENT}</Text>
      <View style={styles.buttons}>
        <Button label="Show owners" onPress={() => choose(true)} />
        <Button label="Leave off" onPress={() => setExplained(false)} plain />
      </View>
    </>
  );
}

function Switch({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Show whose land I am on"
      aria-checked={on}
      style={styles.switch}
      onPress={onPress}
    >
      <Text style={styles.switchText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flex: 1, color: colours.nearBlack, fontSize: 18, fontWeight: '600' },
  text: { flex: 1, color: colours.nearBlack, fontSize: 15 },
  // Without `flex`: in a column that leaves it no height on Android.
  sent: { color: colours.nearBlack, fontSize: 15 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  switch: { minHeight: 48, justifyContent: 'center' },
  switchText: { color: colours.raspberry, fontSize: 15, fontWeight: '600' },
});
