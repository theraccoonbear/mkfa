import {
  isSamePlace,
  knownKinds,
  knownPosition,
  PLACE_KINDS,
  type PlaceKind,
} from '@mkfa/core/saved-places';
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../Button';
import { colours } from '../colours';
import { count } from '../format';
import { Header } from '../Header';
import { Chip } from './Choices';
import { correct, type Correctable, type Patch, type Placing } from './corrections';
import { KIND_NAMES } from './kindNames';
import { describeKinds, namesOf } from './kindText';
import { titleOf } from './titleOf';
import type { SavedPlaces } from './store';

const inDegrees = ({ lat, lon }: { lat: number; lon: number }) =>
  `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

/**
 * What the user can say about a place: which one of the data it is, its kinds and its position
 * (ADR-1213). About several places together only the kinds. Closes after each, so that the screen
 * below says what has changed, with "Undo".
 */
export function CorrectSheet({
  places,
  store,
  locate,
  close,
}: {
  places: readonly Correctable[];
  store: SavedPlaces;
  locate?: ((placing: Omit<Placing, 'back'>) => void) | undefined;
  close: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [place] = places;
  const single = places.length === 1 ? place : undefined;
  const [kinds, setKinds] = useState<ReadonlySet<string>>(
    () => new Set(single ? knownKinds(single.facts) : []),
  );
  const [missing, setMissing] = useState(false);
  const name = single ? titleOf(single) : count(places.length, 'place');
  const say = (patch: Patch, said: string) => {
    close();
    void correct(store, places, patch, `${name}: ${said}`);
  };
  const saveKinds = () => {
    const chosen = PLACE_KINDS.filter((kind) => kinds.has(kind));
    if (chosen.length === 0) return setMissing(true);
    say({ kinds: chosen }, `${namesOf(chosen)}.`);
  };
  const toggle = (kind: PlaceKind) => {
    const next = new Set(kinds);
    if (!next.delete(kind)) next.add(kind);
    setMissing(false);
    setKinds(next);
  };
  return (
    <Modal
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.screen}>
        <Header title={name} back={close} />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingLeft: insets.left + 16, paddingRight: insets.right + 16 },
            { paddingBottom: insets.bottom + 16 },
          ]}
        >
          {single && <Match place={single} say={say} look={locate && closing(close, locate)} />}
          <View style={styles.group}>
            <Title text="Kind" />
            <View style={styles.options}>
              {PLACE_KINDS.map((kind) => (
                <Chip
                  key={kind}
                  role="checkbox"
                  label={KIND_NAMES[kind]}
                  checked={kinds.has(kind)}
                  press={() => toggle(kind)}
                />
              ))}
            </View>
            <View role="status" accessibilityLiveRegion="polite">
              {missing && <Text style={styles.text}>Choose at least one kind.</Text>}
            </View>
            <Button label="Save the kind" onPress={saveKinds} />
          </View>
          {single && <Where place={single} locate={locate && closing(close, locate)} />}
          {single && <TakeBack place={single} say={say} />}
          <Text style={styles.small}>
            A correction stays on this phone. It goes before everything that is found or imported,
            now and later.
          </Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

const closing =
  (close: () => void, locate: (placing: Omit<Placing, 'back'>) => void) =>
  (placing: Omit<Placing, 'back'>) => {
    close();
    locate(placing);
  };

const Title = ({ text }: { text: string }) => (
  <Text role="heading" aria-level={2} style={styles.title}>
    {text}
  </Text>
);

type Say = (patch: Patch, said: string) => void;

function Match({
  place,
  say,
  look,
}: {
  place: Correctable;
  say: Say;
  look?: ((placing: Omit<Placing, 'back'>) => void) | undefined;
}) {
  const { corrections, candidates, offered } = place;
  const { match } = corrections;
  // None of these is left once it was said that none is right.
  const options = match === null ? offered : candidates;
  const { note } = describeKinds(place);
  return (
    <View style={styles.group}>
      {note !== '' && <Text style={styles.text}>{note}</Text>}
      {options.length > 0 && (
        <>
          <Title text="Which place it is" />
          {options.map((one, i) => (
            <View key={i} style={styles.option}>
              <Chip
                role="radio"
                label={[one.name, namesOf(one.kinds)].filter(Boolean).join(' · ')}
                checked={
                  match ? isSamePlace(match, one) : match !== null && isFound(place) && i === 0
                }
                press={() => say({ match: one }, `confirmed as “${one.name}”.`)}
              />
              <Text style={styles.small}>
                At {inDegrees(one)}, from the data of {one.source}
              </Text>
              {look && (
                <Button
                  label={`See ${options.length > 1 ? `number ${i + 1}` : 'it'} on the map`}
                  onPress={() => look({ place, at: one, candidate: one })}
                  plain
                />
              )}
            </View>
          ))}
          <View style={styles.options}>
            <Chip
              role="radio"
              label="None of these"
              checked={match === null}
              press={() => say({ match: null }, 'none of the places found.')}
            />
          </View>
        </>
      )}
    </View>
  );
}

const isFound = ({ lookup }: Correctable) => lookup === 'matched';

function Where({
  place,
  locate,
}: {
  place: Correctable;
  locate?: ((placing: Omit<Placing, 'back'>) => void) | undefined;
}) {
  const at = knownPosition(place.facts);
  return (
    <View style={styles.group}>
      <Title text="Position" />
      <Text style={styles.text}>{at ? inDegrees(at) : 'Not known.'}</Text>
      {locate && (
        <Button
          label={at ? 'Move it on the map' : 'Set it on the map'}
          onPress={() => locate({ place, at })}
          plain
        />
      )}
    </View>
  );
}

const TAKE_BACK = [
  { field: 'match', label: 'Take back which place it is' },
  { field: 'kinds', label: 'Take back the kind' },
  { field: 'position', label: 'Take back the position' },
] as const;

function TakeBack({ place, say }: { place: Correctable; say: Say }) {
  const said = TAKE_BACK.filter(({ field }) => place.corrections[field] !== undefined);
  if (said.length === 0) return null;
  return (
    <View style={styles.group}>
      <Title text="What you have corrected" />
      {said.map(({ field, label }) => (
        <Button
          key={field}
          label={label}
          onPress={() => say({ [field]: undefined }, 'what was found counts again.')}
          plain
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colours.white },
  content: { gap: 24, paddingTop: 8 },
  group: { gap: 12 },
  option: { alignItems: 'flex-start', gap: 4 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 16 },
  small: { color: colours.gray, fontSize: 14 },
});
