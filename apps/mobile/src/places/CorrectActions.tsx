import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';
import { count } from '../format';
import { correct, type Correctable, type Placing } from './corrections';
import { CorrectSheet } from './CorrectSheet';
import { suggestionOf } from './kindText';
import { titleOf } from './titleOf';
import type { SavedPlaces } from './store';

/** Confirms the suggestion for a place with one tap, and leads to everything else about it. */
export function CorrectActions({
  place,
  store,
  locate,
}: {
  place: Correctable;
  store: SavedPlaces;
  /** Opens the map to look for the position. */
  locate: (placing: Omit<Placing, 'back'>) => void;
}) {
  const [open, setOpen] = useState(false);
  const suggestion = suggestionOf(place);
  const others = place.candidates.length - 1;
  return (
    <>
      {suggestion && (
        <View style={styles.buttons}>
          <Button
            label={`Yes, it is “${suggestion.name}”`}
            onPress={() =>
              correct(
                store,
                [place],
                { match: suggestion },
                `${titleOf(place)}: confirmed as “${suggestion.name}”.`,
              )
            }
            plain
          />
        </View>
      )}
      {suggestion && others > 0 && (
        <Text style={styles.small}>
          It could also be {count(others, 'other place')}: see “Correct”.
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Correct: ${titleOf(place)}`}
        style={styles.act}
        onPress={() => setOpen(true)}
      >
        <Text style={styles.actText}>Correct</Text>
      </Pressable>
      {open && (
        <CorrectSheet places={[place]} store={store} locate={locate} close={() => setOpen(false)} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', paddingTop: 8 },
  small: { color: colours.gray, fontSize: 14 },
  act: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  actText: { color: colours.raspberry, fontSize: 16 },
});
