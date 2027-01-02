import { isGoogleMaps, isWebAddress, readSavedAddress } from '@mkfa/core/saved-places';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colours } from '../colours';
import { Button } from '../Button';
import { ExternalLink } from '../ExternalLink';
import { count } from '../format';
import { Header } from '../Header';
import { CorrectActions } from './CorrectActions';
import { CorrectionNotice } from './CorrectionNotice';
import { useCorrected, type Placing } from './corrections';
import { DeletePanel } from './DeletePanel';
import { describeKinds } from './kindText';
import { useLookup } from './lookup';
import { LookupNotice } from './LookupNotice';
import { ListNameField } from './NameField';
import { titleOf } from './titleOf';
import type { SavedPlaces, StoredList, StoredPlace } from './store';
import { useKeyboard } from './useKeyboard';

/** The places of one list, each with its link to Google Maps. */
export function PlaceListScreen({
  store,
  id,
  locate,
  back,
}: {
  store: SavedPlaces;
  id: number;
  /** Opens the map to look for the position of a place. */
  locate: (placing: Omit<Placing, 'back'>) => void;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<StoredList>();
  const [places, setPlaces] = useState<readonly StoredPlace[]>();
  const [names, setNames] = useState<readonly string[]>([]);
  const [failed, setFailed] = useState(false);
  const [changes, setChanges] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const [message, setMessage] = useState<string>();
  /** The place that was taken out last. */
  const [out, setOut] = useState<number>();
  const keyboard = useKeyboard();
  const change = async (work: Promise<void>, said: string, place?: number) => {
    try {
      await work;
      setMessage(said);
      setOut(place);
    } catch {
      // The error is dropped: nothing about a place belongs in a log.
      setMessage('That did not work. Is the storage full?');
    }
    setChanges((before) => before + 1);
  };
  const lookup = useLookup().state;
  const corrected = useCorrected().times;
  useEffect(() => {
    let left = false;
    Promise.all([store.lists(), store.places(id)]).then(
      ([{ lists }, found]) => {
        if (left) return;
        setList(lists.find((one) => one.id === id));
        setNames(lists.filter((one) => one.id !== id).map(({ name }) => name));
        setPlaces(found);
      },
      () => !left && setFailed(true),
    );
    return () => {
      left = true;
    };
    // Read again when the lookup is done, and after a correction.
  }, [store, id, lookup, corrected, changes]);
  return (
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      <Header title={list?.name ?? 'List'} back={back} />
      <LookupNotice />
      {failed && <Text style={styles.message}>The list cannot be read.</Text>}
      <View role="status" accessibilityLiveRegion="polite">
        {message !== undefined && <Text style={styles.message}>{message}</Text>}
      </View>
      <CorrectionNotice store={store} />
      {out !== undefined && (
        <View style={styles.undo}>
          <Button label="Undo" onPress={() => change(store.putBack(id, out), 'Put back.')} plain />
        </View>
      )}
      {places && (
        <FlatList
          keyboardShouldPersistTaps="handled"
          data={places}
          keyExtractor={(place) => String(place.id)}
          renderItem={({ item }) => (
            <Row
              place={item}
              store={store}
              locate={locate}
              takeOut={() =>
                void change(
                  store.takeOut(id, item.id),
                  `Taken out of this list: ${titleOf(item)}.`,
                  item.id,
                )
              }
            />
          )}
          ListHeaderComponent={
            <View style={styles.head}>
              {list?.description && <Text style={styles.text}>{list.description}</Text>}
              <Text style={styles.small}>{count(places.length, 'place')}</Text>
              {list?.origin !== undefined &&
                list.origin !== 'export' &&
                (renaming ? (
                  <ListNameField
                    action="Rename"
                    initial={list.name}
                    taken={names}
                    submit={async (name) => {
                      await store.rename(id, name);
                      setRenaming(false);
                      setChanges((before) => before + 1);
                    }}
                    cancel={() => setRenaming(false)}
                  />
                ) : (
                  <View style={styles.buttons}>
                    <Button label="Rename list" onPress={() => setRenaming(true)} plain />
                  </View>
                ))}
            </View>
          }
          ListFooterComponent={
            list && (
              <DeletePanel
                label="Delete this list"
                question="Delete this list, with the places that are in no other and what you have corrected about them? At Google it stays as it is."
                remove={async () => {
                  await store.remove(id);
                  back();
                }}
              />
            )
          }
          contentContainerStyle={{
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingBottom: insets.bottom,
          }}
        />
      )}
    </View>
  );
}

function Row({
  place,
  store,
  locate,
  takeOut,
}: {
  place: StoredPlace;
  store: SavedPlaces;
  locate: (placing: Omit<Placing, 'back'>) => void;
  takeOut: () => void;
}) {
  const { title, note, url, tags, comment, text: shared, facts } = place;
  const kind = url === null ? 'unknown' : readSavedAddress(url).kind;
  // What a short link leads to cannot be told, but it was shared as a place.
  const isPlace = kind === 'place' || (kind === 'unknown' && shared !== null);
  const isLocated = facts.some(({ lat }) => lat !== null);
  const known = describeKinds(place);
  return (
    <View style={styles.row}>
      <Text style={styles.name}>{titleOf(place)}</Text>
      {[known.kinds, note, comment, tags.join(', ')].map(
        (text, i) =>
          text && (
            <Text key={i} style={styles.text}>
              {text}
            </Text>
          ),
      )}
      {title === null && shared !== null && <Text style={styles.text}>{shared}</Text>}
      {shared !== null && (
        <Text style={styles.small}>
          Shared from Google Maps.{!isLocated && ' Its position is not known yet.'}
        </Text>
      )}
      {known.note !== '' && <Text style={styles.small}>{known.note}</Text>}
      {!isPlace && <Text style={styles.small}>May not be a place</Text>}
      {/* The address comes from a file: nothing but a web page is opened. */}
      {url !== null && isWebAddress(url) && (
        <ExternalLink
          label={isGoogleMaps(url) ? 'Open in Google Maps' : 'Open link'}
          url={url}
          style={styles.link}
        />
      )}
      <CorrectActions place={place} store={store} locate={locate} />
      {/* Android does not tell its accessibility services that a text can be tapped. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Take out of the list: ${titleOf(place)}`}
        style={styles.takeOut}
        onPress={takeOut}
      >
        <Text style={styles.takeOutText}>Take out of the list</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  message: { padding: 16, color: colours.nearBlack, fontSize: 16 },
  head: { gap: 8, padding: 16 },
  row: {
    gap: 4,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colours.lightContour,
  },
  name: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 16 },
  small: { color: colours.gray, fontSize: 14 },
  buttons: { flexDirection: 'row' },
  undo: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 12 },
  takeOut: { alignSelf: 'flex-start', paddingVertical: 14 },
  takeOutText: { color: colours.raspberry, fontSize: 16 },
  link: { alignSelf: 'flex-start', paddingVertical: 14, color: colours.link, fontSize: 16 },
});
