import type { LatLon } from '@mkfa/core';
import { byDistance, PLACE_KINDS, type Choice, type Located } from '@mkfa/core/saved-places';
import { useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../Button';
import { colours } from '../colours';
import { count, formatDistance } from '../format';
import { Header } from '../Header';
import { askPosition } from '../land/position';
import { useUnits } from '../units';
import type { ListedPlace } from './allPlaces';
import { Chip, Choices } from './Choices';
import { KINDS_IN_PLURAL } from './kindNames';
import { describeKinds } from './kindText';
import { LookupNotice } from './LookupNotice';
import { nameOf, PlaceDetails } from './PlaceDetails';
import { select, UNSURE, useArea, useResult, useSelection } from './selection';
import type { SavedPlaces } from './store';

/** The places of some lists that are of some kinds (#211). */
export function CrossScreen({
  store,
  back,
  openMap,
}: {
  store: SavedPlaces;
  back: () => void;
  openMap: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { choice, shown, onlyArea } = useSelection();
  const area = useArea();
  const { all, failed, crossed, unplaced } = useResult(store, true, onlyArea ? area : undefined);
  const setChoice = (next: Choice) => select({ choice: next });
  const [from, setFrom] = useState<LatLon>();
  const [asking, setAsking] = useState<'asking' | 'failed'>();
  const sections = useMemo(() => {
    const sorted = (places: readonly ListedPlace[]): readonly Located<ListedPlace>[] =>
      from ? byDistance(places, from) : places.map((place) => ({ place }));
    return [
      { title: '', data: sorted(crossed.found) },
      ...UNSURE.filter(({ group }) => shown.has(group) && crossed[group].length > 0).map(
        ({ group, label }) => ({ title: label, data: sorted(crossed[group]) }),
      ),
    ];
  }, [crossed, shown, from]);
  const withoutPosition = from
    ? sections.flatMap(({ data }) => data).filter(({ metres }) => metres === undefined).length
    : 0;

  const sortByDistance = async () => {
    setAsking('asking');
    const position = await askPosition();
    setAsking(typeof position === 'string' ? 'failed' : undefined);
    setFrom(typeof position === 'string' ? undefined : position);
  };
  const isCrossed = choice.kinds.size > 0;
  return (
    <View style={styles.screen}>
      <Header title="Lists and kinds" back={back} />
      {failed && <Text style={styles.message}>The saved places cannot be read.</Text>}
      {/* Above the list and not in it, so that the numbers stay in view. */}
      {all && (
        <View role="status" accessibilityLiveRegion="polite" style={styles.result}>
          <View style={styles.line}>
            <Text style={[styles.name, styles.count]}>
              {count(crossed.found.length, 'place')}
              {onlyArea && area && ' in the area of the map'}
            </Text>
            <Button
              label="Show on the map"
              onPress={() => {
                select({ onMap: true });
                openMap();
              }}
              plain
            />
          </View>
          {isCrossed && (
            <Text style={styles.text}>
              {UNSURE.map(({ group, label }) => `${label}: ${crossed[group].length}`).join(' · ')}
            </Text>
          )}
          {onlyArea && unplaced > 0 && (
            <Text style={styles.small}>
              {count(unplaced, 'place')} without a known position:{' '}
              {unplaced === 1 ? 'it is' : 'they are'} left out.
            </Text>
          )}
        </View>
      )}
      {all && (
        <SectionList
          sections={sections}
          keyExtractor={({ place }) => String(place.id)}
          renderItem={({ item }) => <Row {...item} />}
          renderSectionHeader={({ section: { title } }) =>
            title === '' ? null : (
              <Text role="heading" aria-level={2} style={styles.section}>
                {title}
              </Text>
            )
          }
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingBottom: insets.bottom,
          }}
          ListHeaderComponent={
            <View>
              <LookupNotice />
              <View style={styles.choices}>
                <Choices
                  title="In the lists"
                  options={all.lists.map(({ id, name }) => ({ value: id, label: name }))}
                  chosen={choice.lists}
                  choose={(lists) => setChoice({ ...choice, lists })}
                  mode={choice.listMode}
                  setMode={(listMode) => setChoice({ ...choice, listMode })}
                  modes={{ any: 'In at least one of them', all: 'In all of them' }}
                  none="None is chosen: places of all lists."
                />
                <Choices
                  title="And of the kinds"
                  options={PLACE_KINDS.map((kind) => ({
                    value: kind,
                    label: KINDS_IN_PLURAL[kind],
                  }))}
                  chosen={choice.kinds}
                  choose={(kinds) => setChoice({ ...choice, kinds })}
                  mode={choice.kindMode}
                  setMode={(kindMode) => setChoice({ ...choice, kindMode })}
                  modes={{ any: 'At least one of them', all: 'All of them at once' }}
                  none="None is chosen: places of any kind, also of an unknown one."
                />
                {area && (
                  <View style={styles.group}>
                    <Text role="heading" aria-level={2} style={styles.name}>
                      And where
                    </Text>
                    <View style={styles.options}>
                      <Chip
                        role="checkbox"
                        label="Only in the area that the map shows"
                        checked={onlyArea}
                        press={() => select({ onlyArea: !onlyArea })}
                      />
                    </View>
                  </View>
                )}
                {UNSURE.some(({ group }) => crossed[group].length > 0) && (
                  <View style={styles.group}>
                    <Text role="heading" aria-level={2} style={styles.name}>
                      Show these too, below the others
                    </Text>
                    <View style={styles.options}>
                      {UNSURE.filter(({ group }) => crossed[group].length > 0).map(
                        ({ group, label }) => (
                          <Chip
                            key={group}
                            role="checkbox"
                            label={`${label}: ${crossed[group].length}`}
                            checked={shown.has(group)}
                            press={() => {
                              const next = new Set(shown);
                              if (!next.delete(group)) next.add(group);
                              select({ shown: next });
                            }}
                          />
                        ),
                      )}
                    </View>
                  </View>
                )}
                <View
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Order"
                  style={styles.options}
                >
                  <Chip
                    role="radio"
                    label="By name"
                    checked={!from}
                    press={() => {
                      setFrom(undefined);
                      setAsking(undefined);
                    }}
                  />
                  <Chip
                    role="radio"
                    label="Nearest first"
                    checked={from !== undefined}
                    press={() => void sortByDistance()}
                  />
                </View>
                <View role="status" accessibilityLiveRegion="polite">
                  {asking === 'asking' && (
                    <Text style={styles.small}>Waiting for the position.</Text>
                  )}
                  {asking === 'failed' && (
                    <Text style={styles.small}>
                      There is no position, so the order is by name. Location has to be switched on,
                      and the precise one allowed for mkfa.
                    </Text>
                  )}
                  {withoutPosition > 0 && (
                    <Text style={styles.small}>
                      {count(withoutPosition, 'place')} without a known position:{' '}
                      {withoutPosition === 1 ? 'it comes' : 'they come'} last.
                    </Text>
                  )}
                </View>
              </View>
            </View>
          }
        />
      )}
    </View>
  );
}

/** A place, and everything about it once it is tapped. */
function Row({ place, metres }: Located<ListedPlace>) {
  const [open, setOpen] = useState(false);
  const units = useUnits();
  const { kinds } = describeKinds(place);
  const away = metres === undefined ? '' : formatDistance(metres, units, 1);
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
        onPress={() => setOpen(!open)}
      >
        <Text style={styles.name}>{nameOf(place)}</Text>
        {(kinds !== '' || away !== '') && (
          <Text style={styles.text}>{[kinds, away].filter(Boolean).join(' · ')}</Text>
        )}
      </Pressable>
      {open && (
        <View style={styles.details}>
          <PlaceDetails place={place} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  message: { padding: 16, color: colours.nearBlack, fontSize: 16 },
  result: {
    gap: 2,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colours.lightContour,
  },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  count: { flexGrow: 1 },
  choices: { gap: 16, padding: 16 },
  group: { gap: 8 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  section: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colours.topoPaper,
    color: colours.nearBlack,
    fontSize: 16,
    fontWeight: '600',
  },
  row: { borderTopWidth: 1, borderTopColor: colours.lightContour },
  head: {
    minHeight: 56,
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  pressed: { backgroundColor: colours.topoPaper },
  details: { gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  name: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 16 },
  small: { color: colours.gray, fontSize: 14 },
});
