import { knownPosition, withinBox } from '@mkfa/core/saved-places';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';
import { count } from '../format';
import type { ListedPlace } from './allPlaces';
import type { Placing } from './corrections';
import { describeKinds } from './kindText';
import { nameOf, PlaceDetails } from './PlaceDetails';
import { useArea } from './selection';
import type { SavedPlaces } from './store';

/** On the map while saved places are: how many there are, how many are not, and the way out. */
export function PlacesBar({
  placed,
  unplaced,
  failed,
  showAll,
  openList,
  hide,
}: {
  placed: readonly ListedPlace[];
  unplaced: number;
  failed: boolean;
  showAll: () => void;
  openList: () => void;
  hide: () => void;
}) {
  const area = useArea();
  const here = area ? withinBox(placed, area).inside.length : placed.length;
  const said =
    here > 0
      ? `${count(here, 'saved place')} here`
      : placed.length > 0
        ? `None of ${count(placed.length, 'saved place')} here`
        : 'No saved places to show';
  return (
    <View style={styles.bar}>
      <View style={styles.said}>
        <Text style={styles.strong}>{failed ? 'The saved places cannot be read.' : said}</Text>
        {unplaced > 0 && <Text style={styles.small}>{unplaced} not shown: position not known</Text>}
      </View>
      {here === 0 && placed.length > 0 && <Act label="Show all" press={showAll} />}
      <Act label="List" press={openList} />
      <Act label="Hide" press={hide} />
    </View>
  );
}

const Act = ({ label, press }: { label: string; press: () => void }) => (
  <Pressable accessibilityRole="button" style={styles.act} onPress={press}>
    <Text style={styles.actText}>{label}</Text>
  </Pressable>
);

/** A saved place whose symbol was tapped. Nothing is asked of anybody before `askLand`. */
export function PlacePanel({
  place,
  store,
  locate,
  askLand,
}: {
  place: ListedPlace;
  store: SavedPlaces;
  locate: (placing: Omit<Placing, 'back'>) => void;
  askLand: () => void;
}) {
  const { kinds } = describeKinds(place);
  return (
    <View style={styles.panel}>
      <Text role="heading" aria-level={1} style={styles.title}>
        {nameOf(place)}
      </Text>
      {kinds !== '' && <Text style={styles.text}>{kinds}</Text>}
      <PlaceDetails place={place} store={store} locate={locate} />
      {knownPosition(place.facts) && <Button label="Whose land is this?" onPress={askLand} plain />}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    columnGap: 4,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colours.white,
  },
  said: { flexGrow: 1, flexShrink: 1, paddingVertical: 4 },
  strong: { color: colours.nearBlack, fontSize: 15, fontWeight: '600' },
  small: { color: colours.gray, fontSize: 13 },
  act: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  actText: { color: colours.raspberry, fontSize: 16, fontWeight: '600' },
  panel: { gap: 8 },
  title: { color: colours.nearBlack, fontSize: 20, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 16 },
});
