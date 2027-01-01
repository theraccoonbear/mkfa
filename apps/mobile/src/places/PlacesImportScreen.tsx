import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../Button';
import { colours } from '../colours';
import { count } from '../format';
import { Header } from '../Header';
import { type FoundList, notesOf, preview, type Preview, toStore } from './preview';
import type { SavedPlaces } from './store';

/** Shows what the files of an export hold, and stores the chosen lists when asked to. */
export function PlacesImportScreen({
  store,
  uris,
  added,
  back,
}: {
  store: SavedPlaces;
  uris: readonly string[];
  added: () => void;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [found, setFound] = useState<Preview>();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState<string>();
  const [adding, setAdding] = useState(false);
  const busy = useRef(false);
  const left = useRef(false);

  useEffect(() => {
    left.current = false;
    let stopped = false;
    // Another file can come while this screen is open.
    setFound(undefined);
    setMessage(undefined);
    // An error is dropped: nothing about a file belongs in a log.
    preview(store, uris, () => stopped).then(
      (result) => {
        if (stopped || !result) return;
        setFound(result);
        // One that is there is replaced only when it is chosen.
        setChosen(new Set(result.lists.filter(({ there }) => !there).map(({ name }) => name)));
      },
      () => !stopped && setMessage('The saved places cannot be read.'),
    );
    return () => {
      stopped = true;
      left.current = true;
    };
  }, [store, uris]);

  const lists = found?.lists.filter(({ name }) => chosen.has(name)) ?? [];
  const add = async () => {
    // The state is only seen by the next tap after it has been drawn.
    if (busy.current) return;
    busy.current = true;
    setAdding(true);
    try {
      await store.add(lists.map(toStore));
      if (!left.current) added();
    } catch {
      busy.current = false;
      setAdding(false);
      setMessage('Nothing was stored. Is the storage full?');
    }
  };
  const choose = (name: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(name);
    else next.delete(name);
    setChosen(next);
  };

  return (
    <View style={styles.screen}>
      <Header title="Export from Google" back={back} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingLeft: insets.left + 16, paddingRight: insets.right + 16 },
        ]}
      >
        <View role="status" accessibilityLiveRegion="polite" style={styles.messages}>
          {!found && message === undefined && (
            <Text style={styles.text}>Reading the export… A large one takes a while.</Text>
          )}
          {[...(found?.problems ?? []), message].map(
            (text) =>
              text !== undefined && (
                <Text key={text} style={styles.text}>
                  {text}
                </Text>
              ),
          )}
        </View>
        {found?.lists.map((list) => (
          <ListRow
            key={list.name}
            list={list}
            on={chosen.has(list.name)}
            change={(on) => choose(list.name, on)}
          />
        ))}
        {(found?.skipped ?? 0) > 0 && (found?.lists.length ?? 0) > 0 && (
          <Text style={styles.small}>
            {count(found?.skipped ?? 0, 'other CSV file')} in the export, without saved places.
          </Text>
        )}
      </ScrollView>
      <View
        style={[
          styles.buttons,
          {
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
            paddingBottom: insets.bottom + 12,
          },
        ]}
      >
        {adding ? (
          <Text style={styles.text}>Storing…</Text>
        ) : (
          <>
            {lists.length > 0 && (
              <Button label={`Store ${count(lists.length, 'list')}`} onPress={add} />
            )}
            <Button
              label={(found?.lists.length ?? 0) > 0 || (!found && !message) ? 'Cancel' : 'Close'}
              onPress={back}
              plain
            />
          </>
        )}
      </View>
    </View>
  );
}

function ListRow({
  list,
  on,
  change,
}: {
  list: FoundList;
  on: boolean;
  change: (on: boolean) => void;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.texts}>
        <Text style={styles.name}>{list.name}</Text>
        <Text style={styles.text}>{count(list.draft.places.length, 'place')}</Text>
        {notesOf(list).map((note) => (
          <Text key={note} style={styles.small}>
            {note}
          </Text>
        ))}
      </View>
      <Switch
        accessibilityLabel={`${list.there ? 'Replace' : 'Store'} ${list.name}`}
        value={on}
        onValueChange={change}
        trackColor={{ false: colours.switchOff, true: colours.raspberry }}
        thumbColor="white"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 12, paddingBottom: 12 },
  messages: { gap: 8 },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colours.lightContour,
  },
  texts: { flex: 1, gap: 4 },
  name: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 16 },
  small: { color: colours.gray, fontSize: 14 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 12 },
});
