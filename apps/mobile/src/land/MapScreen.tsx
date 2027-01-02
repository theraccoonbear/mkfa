import type { LatLon } from '@mkfa/core';
import { knownPosition } from '@mkfa/core/saved-places';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { formatRadius } from '../format';
import { KeptLink } from '../kept/KeptLink';
import { CorrectionNotice } from '../places/CorrectionNotice';
import { forgetCorrected, startPlacing, usePlacing } from '../places/corrections';
import { PlacingPanel } from '../places/PlacingPanel';
import { PlacePanel, PlacesBar } from '../places/PlacesOnMap';
import { PlacesLink } from '../places/PlacesLink';
import { SavePanel } from '../places/SavePanel';
import { select, setArea, useResult, useSelection } from '../places/selection';
import type { SavedPlaces, Spot } from '../places/store';
import { useKeyboard } from '../places/useKeyboard';
import { useUnits, type Units } from '../units';
import { LandPanel } from './LandPanel';
import { outlinesOf } from './parcelView';
import { PlaceMap } from './PlaceMap';
import { ASKING, askPosition, type Position } from './position';
import { savedShapes } from './shapes';
import { useLandLookup } from './useLandLookup';
import { colours } from '../colours';

/** Above this the middle of the circle says little about where one is. */
const ROUGH_METRES = 100;

const found = ({ accuracy }: Position, units: Units) => {
  const radius = formatRadius(accuracy, units);
  return accuracy > ROUGH_METRES
    ? `Position known only to about ${radius}: the answer is for the middle of the circle, which may not be where you are.`
    : `Position found, accurate to about ${radius}.`;
};

const [sentFrom, kept] =
  Platform.OS === 'web'
    ? [
        'this browser',
        'This page keeps no record of the places you ask about; the browser remembers',
      ]
    : ['this phone', 'The app keeps no record of the places you ask about; it remembers'];

/** The first screen in the browser and on Android: a map, and who owns a place on it. */
export function MapScreen({
  openRecord,
  openRecordings,
  openKept,
  openPlaces,
  openChoice,
  places,
}: {
  /** Absent where nothing can be recorded. */
  openRecord?: (() => void) | undefined;
  openRecordings: () => void;
  /** Absent where no maps can be kept. */
  openKept?: (() => void) | undefined;
  /** Absent where there are no saved places. */
  openPlaces?: (() => void) | undefined;
  /** Where the saved places on the map are chosen. */
  openChoice?: (() => void) | undefined;
  /** Where places are saved. Without it every tap asks about the land. */
  places?: SavedPlaces | undefined;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const beside = width > height;
  const units = useUnits();
  const { land, ask, clear } = useLandLookup();
  const keyboard = useKeyboard();
  const parcels = useMemo(() => outlinesOf(land), [land]);
  const [place, setPlace] = useState<LatLon>();
  /** What is to be saved. Nothing about it is asked of anybody. */
  const [spot, setSpot] = useState<Spot>();
  const { onMap } = useSelection();
  const saved = useResult(places, onMap, undefined, spot);
  const placed = useMemo(
    () =>
      !onMap
        ? []
        : saved.placed.flatMap((one) => {
            const at = knownPosition(one.facts);
            return at ? [{ id: one.id, at, one }] : [];
          }),
    [onMap, saved.placed],
  );
  const shapes = useMemo(() => savedShapes(placed), [placed]);
  /** The saved places that were tapped. Nothing about them is asked before somebody wants it. */
  const [tapped, setTapped] = useState<readonly number[]>([]);
  const opened = tapped.flatMap((id) => placed.find((one) => one.id === id) ?? []);
  const [all, setAll] = useState<readonly LatLon[]>();
  const [position, setPosition] = useState<Position>();
  const [message, setMessage] = useState<string>();
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  const choose = useCallback(
    (next: LatLon) => {
      forgetCorrected();
      setSpot(undefined);
      setTapped([]);
      setPlace(next);
      ask(next);
    },
    [ask],
  );
  const saving = useRef(0);
  /** Ends what was asked, and what is still waiting for a position. */
  const leaveLand = () => {
    saving.current++;
    clear();
    setMessage(undefined);
  };
  /** A place whose position is looked for. Then no touch asks about the land or saves anything. */
  const placing = usePlacing();
  const [point, setPoint] = useState<LatLon>();
  useEffect(() => {
    leaveLand();
    setPoint(placing?.at);
    if (!placing) return;
    setSpot(undefined);
    setTapped([]);
    setPlace(undefined);
    if (placing.at) setAll([placing.at]);
  }, [placing]);
  const openSaved = (ids: readonly number[]) => {
    leaveLand();
    forgetCorrected();
    setSpot(undefined);
    setPlace(undefined);
    setTapped(ids);
  };
  const save = (next: Spot) => {
    leaveLand();
    forgetCorrected();
    setTapped([]);
    setSpot(next);
    setPlace(next.position);
  };
  const locate = async () => {
    setMessage(ASKING);
    const before = saving.current;
    const answer = await askPosition();
    // A place that is being saved meanwhile stays on the screen.
    if (left.current || before !== saving.current) return;
    if (typeof answer === 'string') return setMessage(answer);
    setMessage(found(answer, units));
    setPosition(answer);
    if (placing) setPoint({ lat: answer.lat, lon: answer.lon });
    else choose(answer);
  };

  return (
    <View style={[styles.screen, beside && styles.row, { paddingBottom: keyboard }]}>
      <View style={styles.map}>
        <PlaceMap
          place={placing ? point : (place ?? opened[0]?.at)}
          position={position}
          parcels={parcels}
          choose={placing ? setPoint : choose}
          {...(places && placing && { hold: setPoint, show: all, onArea: setArea })}
          {...(places &&
            !placing && {
              chooseNamed: (named) => save({ source: 'map', ...named }),
              hold: (held) => save({ source: 'user', kinds: [], position: held }),
              saved: shapes,
              openSaved,
              show: all,
              onArea: setArea,
            })}
        />
        <View style={styles.attribution}>
          <Attribution />
        </View>
        {(openKept || openPlaces) && (
          <View style={[styles.links, { top: insets.top + 12 }]} pointerEvents="box-none">
            {openPlaces && <PlacesLink open={openPlaces} />}
            {openKept && <KeptLink open={openKept} />}
            {onMap && openChoice && (
              <PlacesBar
                placed={saved.placed}
                unplaced={saved.unplaced}
                failed={saved.failed}
                showAll={() => setAll(placed.map(({ at }) => at))}
                openList={openChoice}
                hide={() => {
                  select({ onMap: false });
                  setTapped([]);
                }}
              />
            )}
          </View>
        )}
      </View>
      <View style={[beside ? styles.side : styles.below, keyboard > 0 && !beside && styles.typing]}>
        {keyboard === 0 && (
          <View
            style={[
              styles.buttons,
              { paddingRight: insets.right + 12 },
              !beside && { paddingBottom: insets.bottom + 12 },
            ]}
          >
            <Button label="Where am I" icon="my_location" onPress={locate} narrow />
            {openRecord && (
              <Button label="Record" icon="start_recording" onPress={openRecord} plain narrow />
            )}
            <Button
              label="Recordings"
              icon="recordings_list"
              onPress={openRecordings}
              plain
              narrow
            />
          </View>
        )}
        <ScrollView
          style={styles.scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.panel,
            { paddingRight: insets.right + 12 },
            beside && { paddingBottom: insets.bottom + 12 },
          ]}
        >
          {places && <CorrectionNotice store={places} />}
          {!placing && !place && opened.length === 0 && (
            <Text role="heading" aria-level={1} style={styles.title}>
              Who owns this land?
            </Text>
          )}
          <View role="status" accessibilityLiveRegion="polite">
            {message !== undefined && <Text style={styles.text}>{message}</Text>}
          </View>
          {placing && places ? (
            <PlacingPanel store={places} placing={placing} at={point} />
          ) : spot && places ? (
            <SavePanel
              key={`${spot.source} ${spot.position.lat} ${spot.position.lon}`}
              store={places}
              spot={spot}
              askLand={() => choose(spot.position)}
            />
          ) : opened.length > 0 && places ? (
            opened.map(({ id, at, one }) => (
              <PlacePanel
                key={id}
                place={one}
                store={places}
                locate={(next) => startPlacing({ ...next, back: () => undefined })}
                askLand={() => choose(at)}
              />
            ))
          ) : (
            <LandPanel land={land} retry={() => place && choose(place)} />
          )}
          {!placing && !place && opened.length === 0 && places && (
            <Text style={styles.text}>
              To save a place to a list, tap its name on the map, or hold any point.
            </Text>
          )}
          {place && !spot && (
            <Text style={styles.text}>
              Place asked about: {place.lat.toFixed(5)}, {place.lon.toFixed(5)}
            </Text>
          )}
          {place && !spot && places && (
            <Button
              label="Save this place"
              onPress={() => save({ source: 'user', kinds: [], position: place })}
              plain
            />
          )}
          <Text style={styles.small}>
            Privacy: when you tap the map or press “Where am I”, that place is sent from {sentFrom}{' '}
            to the map service of PAD-US and, in Wisconsin and much of Minnesota, to the services
            with the county parcels: that of the State of Wisconsin, or those of the Metropolitan
            Council and of MnGeo, the state’s geospatial office, in Minnesota. Esri hosts the first
            two. The map itself comes from OpenFreeMap, which can see the area shown. {kept} only
            the area last looked at, to about a kilometre.
            {places &&
              ' A place that you save, or look at to save it, is not sent to anybody and stays on this phone. The saved places on the map do too, until you ask whose land one is on.'}
          </Text>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  row: { flexDirection: 'row' },
  map: { flex: 1 },
  attribution: { position: 'absolute', right: 0, bottom: 0 },
  // Beside each other, so that little of the map is covered; large letters wrap.
  links: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  side: { width: '42%', maxWidth: 400 },
  // Of a fixed height, so that the map does not move under a finger when an answer comes, and
  // with the buttons at the bottom, where a thumb reaches them and they do not hide the answer.
  below: { height: '48%', flexDirection: 'column-reverse' },
  // The map makes way for what is typed.
  typing: { height: '75%' },
  scroll: { flex: 1 },
  panel: { gap: 12, paddingVertical: 12, paddingLeft: 12 },
  title: { color: colours.nearBlack, fontSize: 20, fontWeight: '600' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 12, paddingLeft: 12 },
  text: { color: colours.nearBlack, fontSize: 15 },
  small: { color: colours.gray, fontSize: 13 },
});
