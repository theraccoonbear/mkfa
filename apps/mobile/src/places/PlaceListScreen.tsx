import { isGoogleMaps, isWebAddress, readSavedAddress } from '@mkfa/core/saved-places';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colours } from '../colours';
import { ExternalLink } from '../ExternalLink';
import { count } from '../format';
import { Header } from '../Header';
import { DeletePanel } from './DeletePanel';
import { describeKinds } from './kindText';
import { useLookup } from './lookup';
import { LookupNotice } from './LookupNotice';
import type { SavedPlaces, StoredList, StoredPlace } from './store';

/** The places of one list, each with its link to Google Maps. #211 replaces this screen. */
export function PlaceListScreen({
  store,
  id,
  back,
}: {
  store: SavedPlaces;
  id: number;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<StoredList>();
  const [places, setPlaces] = useState<readonly StoredPlace[]>();
  const [failed, setFailed] = useState(false);
  const lookup = useLookup().state;
  useEffect(() => {
    let left = false;
    Promise.all([store.lists(), store.places(id)]).then(
      ([{ lists }, found]) => {
        if (left) return;
        setList(lists.find((one) => one.id === id));
        setPlaces(found);
      },
      () => !left && setFailed(true),
    );
    return () => {
      left = true;
    };
    // Read again when the lookup is done.
  }, [store, id, lookup]);
  return (
    <View style={styles.screen}>
      <Header title={list?.name ?? 'List'} back={back} />
      <LookupNotice />
      {failed && <Text style={styles.message}>The list cannot be read.</Text>}
      {places && (
        <FlatList
          data={places}
          keyExtractor={(place) => String(place.id)}
          renderItem={({ item }) => <Row place={item} />}
          ListHeaderComponent={
            <View style={styles.head}>
              {list?.description && <Text style={styles.text}>{list.description}</Text>}
              <Text style={styles.small}>{count(places.length, 'place')}</Text>
            </View>
          }
          ListFooterComponent={
            list && (
              <DeletePanel
                label="Delete this list"
                question="Delete this list, with the places that are in no other? At Google it stays as it is."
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

function Row({ place }: { place: StoredPlace }) {
  const { title, note, url, tags, comment, text: shared, facts } = place;
  const kind = url === null ? 'unknown' : readSavedAddress(url).kind;
  // What a short link leads to cannot be told, but it was shared as a place.
  const isPlace = kind === 'place' || (kind === 'unknown' && shared !== null);
  const isLocated = facts.some(({ lat }) => lat !== null);
  const known = describeKinds(place);
  return (
    <View style={styles.row}>
      <Text style={styles.name}>{title ?? 'Place without a name'}</Text>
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
  link: { alignSelf: 'flex-start', paddingVertical: 14, color: colours.link, fontSize: 16 },
});
