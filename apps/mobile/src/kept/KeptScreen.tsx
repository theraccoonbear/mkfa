import { Camera, GeoJSONSource, Layer, type CameraRef } from '@maplibre/maplibre-react-native';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { dateAndTime, formatDistance } from '../format';
import { Header } from '../Header';
import { lastPlace, OVERVIEW, rememberPlace } from '../land/lastPlace';
import type { Size } from '../land/parcelView';
import { BaseMap } from '../RouteMap';
import { useUnits, type Units } from '../units';
import { areaOf, boxOf, extent, type Box } from './area';
import { kept } from './kept';
import type { KeptMap, Refusal } from './types';
import { useKept } from './useKept';
import { useOffer, type Offer } from './useOffer';

const TOO_LARGE = 'This area is too large to keep. Zoom in on the map.';
const refusals: Record<Refusal, string> = {
  'too large': TOO_LARGE,
  'no space': 'There is not enough free space on this phone.',
  failed: 'The map could not be kept.',
};
const problems = {
  connection: 'No connection. It goes on by itself when there is one.',
  space: 'The phone is full. It goes on by itself when there is space.',
};

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
const about = (bytes: number) => `about ${Math.max(1, Math.ceil(bytes / 1e6))} MB`;

function formatArea(box: Box, units: Units): string {
  const { width, height } = extent(box);
  return `${formatDistance(width, units, 1)} × ${formatDistance(height, units, 1)}`;
}

function describe(box: Box | undefined, offer: Offer, units: Units): string {
  if (!box || offer.name === 'too large') return TOO_LARGE;
  if (offer.name === 'failed') return 'No answer from the map server. Is there a connection?';
  const size = offer.name === 'size' ? about(offer.bytes) : 'size…';
  return `The area shown, ${formatArea(box, units)}, in full detail: ${size}`;
}

/** Keeps the map of an area for places without a signal, and lists what is kept (ADR-1114). */
export function KeptScreen({ back }: { back: () => void }) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const beside = window.width > window.height;
  const units = useUnits();
  const maps = useKept();
  const camera = useRef<CameraRef>(null);
  const [first] = useState(lastPlace);
  const [view, setView] = useState(first);
  const [size, setSize] = useState<Size>();
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const [starting, setStarting] = useState(false);

  const box = view && size && areaOf(boxOf(view, size));
  const offer = useOffer(box, !maps.some(({ state }) => state === 'kept'), attempt);
  const loading = maps.find(({ state }) => state === 'loading');
  const there = maps.filter(({ state }) => state !== 'loading');
  const shapes = useMemo(() => outlines(maps), [maps]);

  const keep = async () => {
    if (!box || offer.name !== 'size' || starting) return;
    setStarting(true);
    const refusal = await kept.keep(box, offer.style, offer.bytes);
    setMessage(refusal && refusals[refusal]);
    setStarting(false);
  };
  const remove = async (id: string) => {
    setDeleting(undefined);
    setMessage(undefined);
    await kept.remove(id).catch(() => setMessage('The map could not be deleted.'));
  };

  return (
    <View style={styles.screen}>
      <Header title="Offline maps" back={back} />
      <View style={[styles.content, beside && styles.row]}>
        <View
          style={styles.map}
          testID="kept-map"
          onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
        >
          <BaseMap
            centre={first}
            touchRotate={false}
            touchPitch={false}
            onRegionDidChange={({ nativeEvent }) => {
              const { center, zoom, userInteraction } = nativeEvent;
              const next = { lat: center[1], lon: center[0], zoom };
              setView(next);
              if (userInteraction) rememberPlace(next);
            }}
          >
            <Camera
              ref={camera}
              initialViewState={
                first ? { center: [first.lon, first.lat], zoom: first.zoom } : { bounds: OVERVIEW }
              }
            />
            <GeoJSONSource id="kept" data={shapes}>
              <Layer
                id="kept-line"
                type="line"
                paint={{ 'line-color': '#212529', 'line-width': 3, 'line-dasharray': [2, 1] }}
              />
            </GeoJSONSource>
          </BaseMap>
          <View style={[styles.attribution, { bottom: beside ? insets.bottom : 0 }]}>
            <Attribution />
          </View>
        </View>
        <View style={beside ? styles.side : styles.below}>
          <View
            style={[
              styles.buttons,
              { paddingRight: insets.right + 12, paddingBottom: insets.bottom + 12 },
            ]}
          >
            {loading ? (
              <Button label="Cancel" onPress={() => remove(loading.id)} plain />
            ) : offer.name === 'failed' ? (
              <Button label="Try again" onPress={() => setAttempt(attempt + 1)} plain />
            ) : (
              offer.name === 'size' && <Button label="Keep this map" onPress={keep} />
            )}
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[styles.panel, { paddingRight: insets.right + 12 }]}
          >
            {loading ? (
              <Text style={styles.text}>
                Loading the map: {Math.floor(loading.share * 100)}%
                {loading.problem && `\n${problems[loading.problem]}`}
              </Text>
            ) : (
              <Text style={styles.text}>{describe(box, offer, units)}</Text>
            )}
            <View role="status" accessibilityLiveRegion="polite">
              {message !== undefined && <Text style={styles.text}>{message}</Text>}
              {message === undefined && !loading && kept.stopped() && (
                <Text style={styles.text}>
                  The map was larger than the 50 MB allowed, and was not kept. Zoom in on the map.
                </Text>
              )}
            </View>
            {there.map((map) => (
              <Row
                key={map.id}
                map={map}
                units={units}
                asking={deleting === map.id}
                show={() =>
                  camera.current?.fitBounds([...map.box], {
                    padding: { top: 24, right: 24, bottom: 24, left: 24 },
                  })
                }
                ask={(on) => setDeleting(on ? map.id : undefined)}
                remove={() => remove(map.id)}
              />
            ))}
            {there.length > 0 && <Text style={styles.small}>{total(there)}</Text>}
            <Text style={styles.small}>
              {there.length === 0 &&
                'A kept map also shows without a signal, on every screen of the app. '}
              Who owns the land is still asked online.
            </Text>
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

function total(maps: readonly KeptMap[]): string {
  const letters = Math.max(...maps.map((map) => map.letters));
  const all = maps.reduce((sum, map) => sum + map.bytes, letters);
  return `Together ${megabytes(all)} on this phone, with ${megabytes(letters)} of letters and icons for all of them.`;
}

function Row({
  map,
  units,
  asking,
  show,
  ask,
  remove,
}: {
  map: KeptMap;
  units: Units;
  asking: boolean;
  show: () => void;
  ask: (on: boolean) => void;
  remove: () => void;
}) {
  return (
    <View style={styles.item}>
      <Pressable accessibilityRole="button" style={styles.about} onPress={show}>
        <Text style={styles.name}>
          {formatArea(map.box, units)}, {megabytes(map.bytes)}
        </Text>
        <Text style={styles.text}>
          {map.state === 'broken'
            ? 'Not complete. Delete it and keep it again.'
            : dateAndTime(map.keptAt)}
        </Text>
      </Pressable>
      {asking ? (
        <View style={styles.answers}>
          <Button label="Delete" onPress={remove} narrow />
          <Button label="Keep" onPress={() => ask(false)} plain narrow />
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete this map"
          style={styles.delete}
          onPress={() => ask(true)}
        >
          <Text style={styles.deleteText}>Delete…</Text>
        </Pressable>
      )}
    </View>
  );
}

const outlines = (maps: readonly KeptMap[]): GeoJSON.MultiLineString => ({
  type: 'MultiLineString',
  coordinates: maps.map(({ box: [west, south, east, north] }) => [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ]),
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1 },
  row: { flexDirection: 'row' },
  map: { flex: 1 },
  attribution: { position: 'absolute', right: 0, bottom: 0 },
  side: { width: '42%', maxWidth: 400, flexDirection: 'column-reverse' },
  // Of a fixed height: the map above is the area that is kept.
  below: { height: '48%', flexDirection: 'column-reverse' },
  buttons: { flexDirection: 'row', minHeight: 80, paddingTop: 12, paddingLeft: 12 },
  scroll: { flex: 1 },
  panel: { gap: 12, paddingTop: 12, paddingLeft: 12 },
  text: { color: 'black', fontSize: 15 },
  small: { color: '#495057', fontSize: 13 },
  item: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  about: { flexGrow: 1, flexShrink: 1, minHeight: 56, justifyContent: 'center' },
  name: { color: 'black', fontSize: 16, fontWeight: '600' },
  answers: { flexDirection: 'row', gap: 8 },
  delete: { minHeight: 56, minWidth: 56, justifyContent: 'center', paddingHorizontal: 8 },
  deleteText: { color: '#a61e4d', fontSize: 16, fontWeight: '600' },
});
