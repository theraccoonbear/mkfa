import type { LandRecord } from '@mkfa/core/land';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { describeCategory, headline } from './describe';
import type { Answer, Land } from './useLandLookup';
import { colours } from '../colours';

const said = {
  none: 'Tap the map or press “Where am I” to ask about a place.',
  limited: 'Too many places in a short time. Wait a minute, then ask again.',
};

/** What the sources say about a place. Knows nothing of the map or the platform. */
export function LandPanel({ land, retry }: { land: Land; retry: () => void }) {
  const answers = land.status === 'asked' ? land.answers : [];
  const again = land.status === 'limited' || answers.some(({ status }) => status === 'failed');
  const answered = answers.some(({ status }) => status === 'match' || status === 'unknown');
  return (
    <View style={styles.panel}>
      <Text role="status" accessibilityLiveRegion="polite" style={styles.headline}>
        {land.status === 'asked' ? headline(land.answers) : said[land.status]}
      </Text>
      {again && <Button label="Try again" onPress={retry} plain />}
      {answers.map((answer) => (
        <Source key={answer.id} answer={answer} />
      ))}
      {answered && (
        <Text style={styles.small}>
          Boundaries are approximate and are not legal boundaries. Signs and rules at the place come
          first.
        </Text>
      )}
    </View>
  );
}

function Source({ answer }: { answer: Answer }) {
  const { name, status } = answer;
  if (status === 'asking') return <Text style={styles.small}>Asking {name}…</Text>;
  if (status === 'failed') return <Text style={styles.text}>The lookup in {name} failed.</Text>;
  return (
    <>
      {status === 'match' &&
        answer.records.map((record, i) =>
          record.kind === 'parcel' ? (
            <Parcel key={i} record={record} />
          ) : (
            <Area key={i} record={record} />
          ),
        )}
      <Text style={styles.small}>
        Source: {name}, data of {answer.date}.{status === 'unknown' && ' No entry for this place.'}{' '}
        {answer.attribution}
      </Text>
    </>
  );
}

function Parcel({ record: { owner, parcelId, county, date } }: { record: LandRecord }) {
  const names = owner?.names ?? [];
  const label = names.length > 1 || (names.length > 0 && owner?.withheld) ? 'Owners' : 'Owner';
  const rows: Row[] = [
    [label, ownerNames(names, owner?.withheld)],
    ['Parcel number', parcelId],
    ['County', county],
    ['Entry of', date],
  ];
  return <Entry title="Parcel" rows={rows} />;
}

/** A withheld name is said to be withheld, never left out as if it were not known. */
function ownerNames(names: readonly string[], withheld: true | undefined): string | undefined {
  if (!withheld) return names.join('; ') || undefined;
  if (names.length === 0) return WITHHELD;
  return `${names.join('; ')}; another name ${WITHHELD}`;
}

const WITHHELD = 'not published by the county';

function Area({ record }: { record: LandRecord }) {
  const { name, category, manager, owner, publicAccess, designation, date } = record;
  const who = [manager?.names?.join(', '), manager?.type && `(${manager.type})`];
  const rows: Row[] = [
    ['Manager', who.filter(Boolean).join(' ')],
    ['Owner type', owner?.type],
    ['Public access', publicAccess],
    ['Category', describeCategory(category)],
    ['Designation', designation],
    ['Entry of', date],
  ];
  return <Entry title={name ?? 'Area without a name'} rows={rows} />;
}

type Row = readonly [label: string, value: string | undefined];

function Entry({ title, rows }: { title: string; rows: readonly Row[] }) {
  return (
    <View style={styles.area}>
      <Text role="heading" aria-level={2} style={styles.name}>
        {title}
      </Text>
      {rows.map(([label, value]) => (
        <Text key={label} style={styles.text}>
          <Text style={styles.label}>{label}: </Text>
          {value || 'not known'}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  headline: { color: colours.nearBlack, fontSize: 18, fontWeight: '600' },
  area: { gap: 4, padding: 12, borderRadius: 8, backgroundColor: colours.topoPaper },
  name: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
  label: { fontWeight: '600' },
  small: { color: colours.gray, fontSize: 13 },
});
