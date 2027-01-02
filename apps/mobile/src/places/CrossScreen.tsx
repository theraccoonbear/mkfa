import type { LatLon } from '@mkfa/core';
import {
  byDistance,
  crossPlaces,
  isGoogleMaps,
  isWebAddress,
  PLACE_KINDS,
  type Choice,
  type Crossed,
  type Located,
} from '@mkfa/core/saved-places';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colours } from '../colours';
import { ExternalLink } from '../ExternalLink';
import { count, formatDistance } from '../format';
import { Header } from '../Header';
import { askPosition } from '../land/position';
import { useUnits } from '../units';
import { readAll, type ListedPlace } from './allPlaces';
import { Chip, Choices } from './Choices';
import { KINDS_IN_PLURAL } from './kindNames';
import { describeKinds } from './kindText';
import { useLookup } from './lookup';
import { LookupNotice } from './LookupNotice';
import { titleOf } from './titleOf';
import type { SavedPlaces } from './store';

const NOTHING: Choice = { lists: new Set(), listMode: 'any', kinds: new Set(), kindMode: 'any' };
/** Kept until the app ends (#211). */
let lastChoice = NOTHING;

type Unsure = Exclude<keyof Crossed<unknown>, 'found'>;
/** Places that the chosen kind says nothing about, each group counted and shown when asked for. */
const UNSURE: readonly { readonly group: Unsure; readonly label: string }[] = [
  { group: 'suggested', label: 'Only a suggestion' },
  { group: 'unknown', label: 'Kind not known' },
  { group: 'outside', label: 'Outside Minnesota and Wisconsin' },
];

/** The places of some lists that are of some kinds (#211). */
export function CrossScreen({ store, back }: { store: SavedPlaces; back: () => void }) {
  const insets = useSafeAreaInsets();
  const [all, setAll] = useState<Awaited<ReturnType<typeof readAll>>>();
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState(lastChoice);
  const [shown, setShown] = useState<ReadonlySet<Unsure>>(new Set());
  const [from, setFrom] = useState<LatLon>();
  const [asking, setAsking] = useState<'asking' | 'failed'>();
  const lookup = useLookup().state;
  useEffect(() => {
    let left = false;
    readAll(store).then(
      (read) => {
        if (left) return;
        setAll(read);
        // A list may be gone since it was chosen.
        setChoice((before) => ({
          ...before,
          lists: new Set(read.lists.map(({ id }) => id).filter((id) => before.lists.has(id))),
        }));
      },
      () => !left && setFailed(true),
    );
    return () => {
      left = true;
    };
    // Read again when the lookup is done.
  }, [store, lookup]);
  useEffect(() => {
    lastChoice = choice;
  }, [choice]);

  const crossed = useMemo(() => crossPlaces(all?.places ?? [], choice), [all, choice]);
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
          <Text style={styles.name}>{count(crossed.found.length, 'place')}</Text>
          {isCrossed && (
            <Text style={styles.text}>
              {UNSURE.map(({ group, label }) => `${label}: ${crossed[group].length}`).join(' · ')}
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
                              setShown(next);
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
  const { title, url, text, entries } = place;
  const { kinds, note } = describeKinds(place);
  const away = metres === undefined ? '' : formatDistance(metres, units, 1);
  const name = title ?? text ?? titleOf(place);
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
        onPress={() => setOpen(!open)}
      >
        <Text style={styles.name}>{name}</Text>
        {(kinds !== '' || away !== '') && (
          <Text style={styles.text}>{[kinds, away].filter(Boolean).join(' · ')}</Text>
        )}
      </Pressable>
      {open && (
        <View style={styles.details}>
          {note !== '' && <Text style={styles.small}>{note}</Text>}
          {entries.map(({ list, note: own, tags, comment }, i) => (
            <Text key={i} style={styles.text}>
              {[`In ${list}`, own, comment, tags.join(', ')].filter(Boolean).join('\n')}
            </Text>
          ))}
          {/* The address comes from a file: nothing but a web page is opened. */}
          {url !== null && isWebAddress(url) && (
            <ExternalLink
              label={isGoogleMaps(url) ? 'Open in Google Maps' : 'Open link'}
              url={url}
              style={styles.link}
            />
          )}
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
  link: { alignSelf: 'flex-start', paddingVertical: 14, color: colours.link, fontSize: 16 },
});
