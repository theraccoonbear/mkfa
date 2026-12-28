import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { recorder, type Recordings } from '../../modules/recorder';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { count, dateAndTime } from '../format';
import { Header } from '../Header';
import { AsRecordedCard } from '../history/AsRecorded';
import { RidesCard, RidesPanel } from '../history/Rides';
import { Title } from '../history/StatisticsPanel';
import { UnreliableNotice } from '../history/UnreliableNotice';
import { Numbers } from '../Numbers';
import type { Ride } from '../history/view';
import { TrackMap } from '../RouteMap';
import { preview, Refusal, type Preview } from './convert';
import type { GpxFile } from './limits';
import { colours } from '../colours';

/** Shows what a GPX file holds, and adds it to the recordings when asked to. */
export function ImportScreen({
  file,
  source,
  added,
  back,
}: {
  /** Undefined when the page was loaded again: the browser does not keep the file. */
  file: GpxFile | undefined;
  source: Recordings;
  added: (ids: readonly number[]) => void;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const beside = width > height;
  const [progress, setProgress] = useState(0);
  const [found, setFound] = useState<Preview>();
  const [message, setMessage] = useState(file ? undefined : 'No file is open.');
  const [adding, setAdding] = useState(false);
  const left = useRef(false);
  const busy = useRef(false);

  useEffect(() => {
    left.current = false;
    if (!file) return;
    let stopped = false;
    // An error is dropped: nothing about a file belongs in a log.
    preview(file, setProgress, () => stopped).then(
      (result) => {
        if (!stopped) setFound(result);
      },
      (error: unknown) => {
        if (stopped) return;
        setMessage(error instanceof Refusal ? error.message : 'The file cannot be read.');
      },
    );
    return () => {
      stopped = true;
      left.current = true;
    };
  }, [file]);

  const add = async () => {
    // The state is only seen by the next tap after it has been drawn.
    if (!found || busy.current) return;
    busy.current = true;
    setAdding(true);
    try {
      const ids = await source.add(found.recordings);
      if (!left.current) added(ids);
    } catch {
      busy.current = false;
      setAdding(false);
      setMessage('Nothing was added: the recording could not be saved. Is the storage full?');
    }
  };

  const recordings = found?.recordings.length ?? 0;
  const inParts = found?.kind === 'partOnFoot';
  const notes = found
    ? [
        `${count(found.points, 'point')}, from ${dateAndTime(found.startedAt)} to ${dateAndTime(found.endedAt)}.`,
        recordings > 1 && `The file has ${recordings} tracks. Each becomes a recording.`,
        found.unreliable > 0 &&
          recordings > 1 &&
          `No reliable route could be worked out for ${count(found.unreliable, 'track')}, so the points are shown as recorded.`,
        found.withoutTime > 0 &&
          `Left out, because the time is missing: ${count(found.withoutTime, 'point')}.`,
        found.backwards > 0 && `The time goes back ${count(found.backwards, 'time')} in the file.`,
        found.endedAt > Date.now() &&
          'The file has times in the future. They are kept as they are.',
        'Names, places and planned routes in the file are not kept.',
      ].filter((note) => note !== false)
    : [];

  return (
    <View style={styles.screen}>
      <Header title="GPX file" back={back} />
      {!recorder.available && <Text style={styles.notice}>{IN_MEMORY}</Text>}
      <View style={[styles.content, beside && styles.row]}>
        <View style={styles.map}>
          {found && (
            <>
              <TrackMap
                key={String(beside)}
                stretches={found.stretches}
                rides={found.rideLines}
                live={false}
                id={undefined}
                padding={{ top: 24, right: 24, bottom: 24 + 24 * fontScale, left: 24 }}
              />
              <View style={[styles.attribution, { bottom: beside ? insets.bottom : 0 }]}>
                <Attribution />
              </View>
            </>
          )}
        </View>
        <ScrollView
          style={beside ? styles.side : styles.below}
          contentContainerStyle={[
            styles.panel,
            {
              paddingLeft: beside ? 12 : insets.left + 12,
              paddingRight: insets.right + 12,
              paddingBottom: insets.bottom + 12,
            },
          ]}
        >
          {found?.kind === 'notOnFoot' && <AsRecordedCard travel={found.travel} chosen={false} />}
          {found?.kind === 'unreliable' && recordings === 1 && <UnreliableNotice />}
          {inParts && (
            <>
              <RidesCard rides={found.rides} of={recordings > 1 ? 'file' : 'recording'} />
              <Title>On foot</Title>
            </>
          )}
          {found && <Numbers distance={found.distance} duration={found.duration} />}
          {inParts && <RidesPanel rides={[total(found.rides)]} />}
          {notes.map((note) => (
            <Text key={note} style={styles.text}>
              {note}
            </Text>
          ))}
          {!found && message === undefined && (
            <Text style={styles.text}>Reading the file… {Math.floor(progress * 100)} %</Text>
          )}
          {message !== undefined && (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              {message}
            </Text>
          )}
          <View style={styles.buttons}>
            {adding ? (
              <Text style={styles.text}>Adding…</Text>
            ) : (
              <>
                {found && (
                  <Button
                    label={recordings > 1 ? `Add ${recordings} recordings` : 'Add to recordings'}
                    onPress={add}
                  />
                )}
                <Button label={found ? 'Cancel' : 'Close'} onPress={back} plain />
              </>
            )}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

/** One line for all of them: a file can have a hundred. */
const total = (rides: readonly Ride[]): Ride => ({
  track: {
    stretches: [],
    distance: rides.reduce((sum, { track }) => sum + track.distance, 0),
  },
  duration: rides.reduce((sum, { duration }) => sum + duration, 0),
});

const IN_MEMORY =
  Platform.OS === 'web'
    ? 'The file stays in this browser and is not sent anywhere. What you add is gone after a reload.'
    : 'Recordings cannot be stored here yet. What you add is gone when the app is closed.';

const styles = StyleSheet.create({
  screen: { flex: 1 },
  notice: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colours.paleYellow,
    color: colours.nearBlack,
    fontSize: 14,
  },
  content: { flex: 1 },
  row: { flexDirection: 'row' },
  map: { flex: 1 },
  attribution: { position: 'absolute', right: 0 },
  side: { flexGrow: 0, width: '42%', maxWidth: 400 },
  below: { flexGrow: 0, maxHeight: '60%' },
  panel: { gap: 12, paddingTop: 12 },
  text: { color: colours.nearBlack, fontSize: 15 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
