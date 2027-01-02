import { PLACE_KINDS, type PlaceKind } from '@mkfa/core/saved-places';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';
import { KIND_NAMES } from './kindNames';
import { ListNameField, NameInput } from './NameField';
import type { SavedPlaces, Spot, StoredList } from './store';

const FAILED = 'That did not work. Is the storage full?';

/**
 * Saves a place of the map to lists: a tap on a list puts it in or takes it out, at once. Makes no
 * request. The name and the kind of a held point can be given before or after that.
 */
export function SavePanel({
  store,
  spot: first,
  askLand,
}: {
  store: SavedPlaces;
  spot: Spot;
  askLand: () => void;
}) {
  const [spot, setSpot] = useState(first);
  const [lists, setLists] = useState<readonly StoredList[]>([]);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [message, setMessage] = useState<string>();
  const [undo, setUndo] = useState<StoredList>();
  const [naming, setNaming] = useState(false);
  const place = useRef<number | null>(null);
  const left = useRef(false);
  const turn = useRef<Promise<unknown>>(Promise.resolve());

  /** One after the other: the first one decides which id the place has. */
  const inTurn = (work: () => Promise<void>): Promise<void> => {
    const next = turn.current.then(work).catch(() => {
      // The error is dropped: it can have the name of the place.
      if (!left.current) setMessage(FAILED);
    });
    turn.current = next;
    return next;
  };
  const refresh = async () => {
    const { lists: stored } = await store.lists();
    const within = place.current === null ? [] : await store.listsWith(place.current);
    if (left.current) return;
    setLists(stored);
    setChosen(new Set(within));
  };
  useEffect(() => {
    left.current = false;
    void inTurn(async () => {
      place.current = await store.savedAt(first);
      await refresh();
    });
    return () => {
      left.current = true;
    };
    // The panel is made anew for another place.
  }, []);

  const putIn = async (list: number, name: string) => {
    place.current = await store.save(list, place.current, spot);
    await refresh();
    setUndo(undefined);
    setMessage(`Saved to “${name}”.`);
  };
  const toggle = (list: StoredList) =>
    inTurn(async () => {
      const id = place.current;
      if (id === null || !(await store.listsWith(id)).includes(list.id)) {
        return putIn(list.id, list.name);
      }
      await store.takeOut(list.id, id);
      await refresh();
      setUndo(list);
      setMessage(`Taken out of “${list.name}”.`);
    });
  const putBack = (list: StoredList) =>
    inTurn(async () => {
      if (place.current === null) return;
      await store.putBack(list.id, place.current);
      await refresh();
      setUndo(undefined);
      setMessage(`Saved to “${list.name}” again.`);
    });
  const change = (next: Spot) => {
    setSpot(next);
    void inTurn(async () => {
      if (place.current !== null) await store.correct(place.current, next);
    });
  };
  const toggleKind = (kind: PlaceKind) =>
    change({
      ...spot,
      kinds: spot.kinds.includes(kind)
        ? spot.kinds.filter((one) => one !== kind)
        : [...spot.kinds, kind],
    });

  const { lat, lon } = spot.position;
  const held = spot.source === 'user';
  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <Text role="heading" aria-level={1} style={styles.title}>
          {held ? 'Save this point' : spot.name}
        </Text>
        <Text style={styles.small}>
          {!held &&
            `${spot.kinds.map((kind) => KIND_NAMES[kind]).join(', ') || 'Kind not known'} · `}
          {lat.toFixed(5)}, {lon.toFixed(5)}
        </Text>
      </View>
      {held && (
        <NameInput
          label="Name of the place"
          value={spot.name ?? ''}
          change={(name) => setSpot((before) => ({ ...before, name: name || undefined }))}
          leave={() => change({ ...spot, name: spot.name?.trim() || undefined })}
        />
      )}
      <View role="status" accessibilityLiveRegion="polite">
        {message !== undefined && <Text style={styles.text}>{message}</Text>}
      </View>
      {undo && <Button label="Undo" onPress={() => putBack(undo)} plain />}
      <View style={styles.group}>
        <Text style={styles.text}>
          {lists.length > 0 ? 'Tap a list to save it there:' : 'There is no list yet.'}
        </Text>
        {lists.map((list) => (
          <Choice
            key={list.id}
            label={list.name}
            on={chosen.has(list.id)}
            press={() => void toggle(list)}
          />
        ))}
        {!naming && <Choice label="New list" press={() => setNaming(true)} />}
      </View>
      {naming && (
        <ListNameField
          action="Make list"
          taken={lists.map(({ name }) => name)}
          submit={async (name) => {
            const list = await store.make(name);
            setNaming(false);
            await inTurn(() => putIn(list, name));
          }}
          cancel={() => setNaming(false)}
        />
      )}
      {held && (
        <View style={styles.group}>
          <Text style={styles.text}>What it is, if you like:</Text>
          {PLACE_KINDS.map((kind) => (
            <Choice
              key={kind}
              label={KIND_NAMES[kind]}
              on={spot.kinds.includes(kind)}
              press={() => toggleKind(kind)}
            />
          ))}
        </View>
      )}
      <Button label="Whose land is this?" onPress={askLand} plain />
    </View>
  );
}

/** With `on` it can be switched, and a tick says that it is on, not the colour alone. */
function Choice({ label, on, press }: { label: string; on?: boolean; press: () => void }) {
  return (
    <Pressable
      accessibilityRole={on === undefined ? 'button' : 'checkbox'}
      {...(on !== undefined && { accessibilityState: { checked: on } })}
      accessibilityLabel={label}
      style={[styles.choice, on && styles.chosen]}
      onPress={press}
    >
      <Text style={[styles.choiceText, on && styles.chosenText]}>{on ? `✓ ${label}` : label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  head: { gap: 4 },
  title: { color: colours.nearBlack, fontSize: 20, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
  small: { color: colours.gray, fontSize: 13 },
  group: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  choice: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colours.raspberry,
    backgroundColor: colours.white,
  },
  chosen: { backgroundColor: colours.raspberry },
  choiceText: { color: colours.raspberry, fontSize: 16, fontWeight: '600' },
  chosenText: { color: colours.white },
});
