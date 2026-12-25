import type { LandRecord } from '@mkfa/core/land';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { describeCategory, headline } from './describe';
import type { Land } from './useLandLookup';

const said = {
  none: 'Tap the map or press “Where am I” to ask about a place.',
  asking: 'Asking PAD-US… This can take up to half a minute.',
  limited: 'Too many places in a short time. Wait a minute, then ask again.',
};

/** What PAD-US says about a place, with its source. Knows nothing of the map or the platform. */
export function LandPanel({ land, retry }: { land: Land; retry: () => void }) {
  const result = land.status === 'answered' ? land.result : undefined;
  const again = land.status === 'limited' || result?.status === 'failed';
  return (
    <View style={styles.panel}>
      <Text role="status" accessibilityLiveRegion="polite" style={styles.headline}>
        {land.status === 'answered' ? headline(land.result) : said[land.status]}
      </Text>
      {again && <Button label="Try again" onPress={retry} plain />}
      {result?.status === 'match' &&
        result.records.map((record, i) => <Area key={i} record={record} />)}
      {(result?.status === 'match' || result?.status === 'unknown') && (
        <>
          <Text style={styles.small}>
            Boundaries are approximate and are not legal boundaries. Signs and rules at the place
            come first.
          </Text>
          <Text style={styles.small}>
            Source: {result.name}, data of {result.date}. {result.attribution}
          </Text>
        </>
      )}
    </View>
  );
}

function Area({ record }: { record: LandRecord }) {
  const { name, category, manager, owner, publicAccess, designation, date } = record;
  const who = [manager?.names?.join(', '), manager?.type && `(${manager.type})`];
  const rows = [
    ['Manager', who.filter(Boolean).join(' ')],
    ['Owner type', owner?.type],
    ['Public access', publicAccess],
    ['Category', describeCategory(category)],
    ['Designation', designation],
    ['Entry of', date],
  ];
  return (
    <View style={styles.area}>
      <Text role="heading" aria-level={2} style={styles.name}>
        {name ?? 'Area without a name'}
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
  headline: { color: 'black', fontSize: 18, fontWeight: '600' },
  area: { gap: 4, padding: 12, borderRadius: 8, backgroundColor: '#f1f3f5' },
  name: { color: 'black', fontSize: 16, fontWeight: '600' },
  text: { color: 'black', fontSize: 15 },
  label: { fontWeight: '600' },
  small: { color: '#495057', fontSize: 13 },
});
