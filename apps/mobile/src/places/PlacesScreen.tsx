import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../Button';
import { colours } from '../colours';
import { ExternalLink } from '../ExternalLink';
import { count } from '../format';
import { Header } from '../Header';
import { forgetCorrected, stopPlacing } from './corrections';
import { DeletePanel } from './DeletePanel';
import { startLookup } from './lookup';
import { LookupNotice } from './LookupNotice';
import { ListNameField } from './NameField';
import { useKeyboard } from './useKeyboard';
import type { SavedPlaces } from './store';

/** The lists of saved places, and how to get them. `covered`: another screen lies on this one. */
export function PlacesScreen({
  store,
  covered,
  open,
  openCross,
  openFiles,
  back,
}: {
  store: SavedPlaces;
  covered: boolean;
  open: (list: number) => void;
  openCross: () => void;
  openFiles: () => void;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [found, setFound] = useState<Awaited<ReturnType<SavedPlaces['lists']>>>();
  const [failed, setFailed] = useState(false);
  const [areTargets, setAreTargets] = useState<boolean | null>(null);
  const [naming, setNaming] = useState(false);
  const keyboard = useKeyboard();
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (covered) return;
    forgetCorrected();
    stopPlacing();
    let left = false;
    store.lists().then(
      (lists) => {
        if (left) return;
        setFound(lists);
        setFailed(false);
        void startLookup();
      },
      () => !left && setFailed(true),
    );
    store.areShareTargets().then(
      (are) => !left && setAreTargets(are),
      // Without an answer there is no switch.
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [store, covered, changes]);
  const lists = found?.lists ?? [];
  const changeTargets = (on: boolean) => {
    setAreTargets(on);
    store.setShareTargets(on).catch(() => setAreTargets(!on));
  };
  return (
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      <Header title="Saved places" back={back} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingLeft: insets.left,
          paddingRight: insets.right,
          paddingBottom: insets.bottom,
        }}
      >
        {failed && <Text style={styles.message}>The saved places cannot be read.</Text>}
        {(found?.damagedFiles ?? 0) > 0 && (
          <Text style={[styles.message, styles.notice]}>
            Earlier saved places could not be opened, because the file that holds them is damaged.
            The file was not deleted: it is kept on this device. Recordings are not affected. Open
            your export again to have the lists back.
          </Text>
        )}
        <LookupNotice />
        {lists.length > 0 && (
          <View style={[styles.panel, styles.buttons]}>
            <Button label="Cross lists with kinds" onPress={openCross} />
          </View>
        )}
        {lists.map(({ id, name, places }) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${count(places, 'place')}`}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            onPress={() => open(id)}
          >
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.text}>{count(places, 'place')}</Text>
          </Pressable>
        ))}
        <View style={styles.panel}>
          {naming ? (
            <ListNameField
              action="Make list"
              taken={lists.map(({ name }) => name)}
              submit={async (name) => {
                await store.make(name);
                setNaming(false);
                setChanges((before) => before + 1);
              }}
              cancel={() => setNaming(false)}
            />
          ) : (
            <View style={styles.buttons}>
              <Button label="New list" onPress={() => setNaming(true)} plain />
            </View>
          )}
          <Text style={styles.text}>
            To add a place, tap its name on the map, or hold any point there. Or share it from
            Google Maps to mkfa, or to one of your lists. It is stored at once, also without a
            signal.
          </Text>
          {areTargets !== null && (
            <View style={styles.option}>
              <Text style={[styles.text, styles.optionText]}>
                Show my lists in Android’s share sheet
              </Text>
              <Switch
                accessibilityLabel="Show my lists in Android’s share sheet"
                value={areTargets}
                onValueChange={changeTargets}
                trackColor={{ false: colours.switchOff, true: colours.raspberry }}
                thumbColor="white"
              />
            </View>
          )}
        </View>
        <View style={styles.panel}>
          <Text style={styles.text}>
            {lists.length === 0 && 'Your lists from Google Maps can be shown here. '}
            Get them from Google Takeout: deselect all products, then choose only “Saved”, which has
            your lists. Google sends a message when the export is ready. Download it, and open the
            zip file here.
          </Text>
          <ExternalLink
            label="Google Takeout"
            url="https://takeout.google.com/"
            style={styles.link}
          />
          <View style={styles.buttons}>
            <Button label="Open export" onPress={openFiles} plain={lists.length > 0} />
          </View>
          <Text style={styles.small}>
            The lists stay on this phone and are not sent anywhere. Nothing is changed at Google.
          </Text>
        </View>
        {lists.length > 0 && (
          <DeletePanel
            label="Delete all lists"
            question="Delete all lists from exports, with their places and what you have corrected about them? What you have shared or saved here stays, and so does everything at Google."
            remove={async () => {
              await store.removeImported();
              setChanges((before) => before + 1);
            }}
          />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  message: { padding: 16, color: colours.nearBlack, fontSize: 16 },
  notice: { backgroundColor: colours.paleYellow },
  row: {
    minHeight: 64,
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colours.lightContour,
  },
  pressed: { backgroundColor: colours.topoPaper },
  name: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 16 },
  small: { color: colours.gray, fontSize: 14 },
  panel: { gap: 12, padding: 16 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionText: { flex: 1 },
  buttons: { flexDirection: 'row' },
  link: { alignSelf: 'flex-start', paddingVertical: 14, color: colours.link, fontSize: 16 },
});
