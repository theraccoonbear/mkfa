import type { LatLon } from '@mkfa/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { formatRadius } from '../format';
import { useUnits, type Units } from '../units';
import { LandPanel } from './LandPanel';
import { outlinesOf } from './parcelView';
import { PlaceMap } from './PlaceMap';
import { ASKING, askPosition, type Position } from './position';
import { useLandLookup } from './useLandLookup';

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
}: {
  /** Absent where nothing can be recorded. */
  openRecord?: (() => void) | undefined;
  openRecordings: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const beside = width > height;
  const units = useUnits();
  const { land, ask } = useLandLookup();
  const parcels = useMemo(() => outlinesOf(land), [land]);
  const [place, setPlace] = useState<LatLon>();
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
      setPlace(next);
      ask(next);
    },
    [ask],
  );
  const locate = async () => {
    setMessage(ASKING);
    const answer = await askPosition();
    if (left.current) return;
    if (typeof answer === 'string') return setMessage(answer);
    setMessage(found(answer, units));
    setPosition(answer);
    choose(answer);
  };

  return (
    <View style={[styles.screen, beside && styles.row]}>
      <View style={styles.map}>
        <PlaceMap place={place} position={position} parcels={parcels} choose={choose} />
        <View style={styles.attribution}>
          <Attribution />
        </View>
      </View>
      <ScrollView
        style={beside ? styles.side : styles.below}
        contentContainerStyle={[
          styles.panel,
          { paddingRight: insets.right + 12, paddingBottom: insets.bottom + 12 },
        ]}
      >
        <Text role="heading" aria-level={1} style={styles.title}>
          Who owns this land?
        </Text>
        <View style={styles.buttons}>
          <Button label="Where am I" onPress={locate} />
          {openRecord && <Button label="Record" onPress={openRecord} plain />}
          <Button label="Recordings" onPress={openRecordings} plain />
        </View>
        <Text role="status" style={message === undefined ? undefined : styles.text}>
          {message}
        </Text>
        {place && (
          <Text style={styles.text}>
            Place asked about: {place.lat.toFixed(5)}, {place.lon.toFixed(5)}
          </Text>
        )}
        <LandPanel land={land} retry={() => place && choose(place)} />
        <Text style={styles.small}>
          Privacy: when you tap the map or press “Where am I”, that place is sent from {sentFrom} to
          the map service of PAD-US and, in Wisconsin and around Minneapolis and Saint Paul, to the
          service with the county parcels: that of the State of Wisconsin or of the Metropolitan
          Council in Minnesota. Esri hosts the first two. The map itself comes from OpenFreeMap,
          which can see the area shown. {kept} only the area last looked at, to about a kilometre.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  row: { flexDirection: 'row' },
  map: { flex: 1 },
  attribution: { position: 'absolute', right: 0, bottom: 0 },
  side: { flexGrow: 0, width: '42%', maxWidth: 400 },
  // Of a fixed height, so that the map does not move under a finger when an answer comes.
  below: { flexGrow: 0, flexShrink: 0, height: '48%' },
  panel: { gap: 12, paddingTop: 12, paddingLeft: 12 },
  title: { color: 'black', fontSize: 20, fontWeight: '600' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  text: { color: 'black', fontSize: 15 },
  small: { color: '#495057', fontSize: 13 },
});
