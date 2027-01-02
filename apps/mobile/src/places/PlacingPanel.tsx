import type { LatLon } from '@mkfa/core';
import { useEffect } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';
import { correct, stopPlacing, type Placing } from './corrections';
import { titleOf } from './titleOf';
import type { SavedPlaces } from './store';

/** Below the map while the position of a place is looked for there. Asks nothing of anybody. */
export function PlacingPanel({
  store,
  placing,
  at,
}: {
  store: SavedPlaces;
  placing: Placing;
  /** The point that was touched, or where it began. */
  at: LatLon | undefined;
}) {
  const { place, candidate, back } = placing;
  const name = titleOf(place);
  const isCandidate = candidate !== undefined && at === placing.at;
  const leave = () => {
    stopPlacing();
    back();
  };
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => subscription.remove();
  }, [placing]);
  const save = async () => {
    if (!at) return;
    const { lat, lon } = at;
    await correct(
      store,
      [place],
      isCandidate ? { match: candidate } : { position: { lat, lon } },
      isCandidate ? `${name}: confirmed as “${candidate.name}”.` : `${name}: position set.`,
    );
    leave();
  };
  return (
    <View style={styles.panel}>
      <Text role="heading" aria-level={1} style={styles.title}>
        {isCandidate ? `Is this “${name}”?` : `Where is “${name}”?`}
      </Text>
      <Text style={styles.text}>
        {isCandidate
          ? `“${candidate.name}” in the data of ${candidate.source}. If the place is elsewhere, tap there.`
          : 'Move the map, and tap the place. That is not sent to anybody.'}
      </Text>
      {at && (
        <Text style={styles.small}>
          {at.lat.toFixed(5)}, {at.lon.toFixed(5)}
        </Text>
      )}
      {at && (isCandidate || at !== placing.at) && (
        <Button label={isCandidate ? 'Yes, this is it' : 'It is here'} onPress={save} />
      )}
      <Button label="Cancel" onPress={leave} plain />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  title: { color: colours.nearBlack, fontSize: 20, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
  small: { color: colours.gray, fontSize: 13 },
});
