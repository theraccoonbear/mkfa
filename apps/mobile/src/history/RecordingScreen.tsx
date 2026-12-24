import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Recordings } from '../../modules/recorder';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { dateAndTime } from '../format';
import { Header } from '../Header';
import { Numbers } from '../Numbers';
import { elapsedMs } from '../record/elapsed';
import { read, type Shown } from '../record/read';
import { TrackMap } from '../RouteMap';
import { ExamplesNotice } from './ExamplesNotice';

/** One finished recording on the map. */
export function RecordingScreen({
  source,
  id,
  back,
}: {
  source: Recordings;
  id: number;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState<Shown>();
  const [message, setMessage] = useState<string | undefined>('Reading the recording…');
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let left = false;
    const load = async () => {
      // An error is dropped: nothing about a recording belongs in a log.
      try {
        const recording = await source.find(id);
        const all = recording && (await read(source, recording, undefined));
        if (left) return;
        setShown(all ?? undefined);
        setMessage(all ? undefined : 'This recording does not exist.');
      } catch {
        if (!left) setMessage('The recording cannot be read.');
      }
    };
    void load();
    return () => {
      left = true;
    };
  }, [source, id]);

  const remove = async () => {
    try {
      await source.remove(id);
      back();
    } catch {
      setAsking(false);
      setMessage('The recording could not be deleted.');
    }
  };

  return (
    <View style={styles.screen}>
      <Header title={shown ? dateAndTime(shown.recording.startedAt) : 'Recording'} back={back} />
      <ExamplesNotice />
      <View style={styles.map}>
        {shown && (
          <>
            <TrackMap stretches={shown.track.stretches} live={false} id={id} />
            <Numbers
              distance={shown.track.distance}
              duration={elapsedMs(shown.recording, shown.recording.endedAt ?? 0)}
              top={12}
            />
            <View style={styles.attribution}>
              <Attribution />
            </View>
          </>
        )}
      </View>
      <View
        style={[
          styles.panel,
          {
            paddingLeft: insets.left + 12,
            paddingRight: insets.right + 12,
            paddingBottom: insets.bottom + 12,
          },
        ]}
      >
        {message !== undefined && <Text style={styles.message}>{message}</Text>}
        {asking && (
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            Delete this recording and its route for good?
          </Text>
        )}
        {shown && (
          <View style={styles.buttons}>
            {asking ? (
              <>
                <Button label="Delete" onPress={remove} />
                <Button label="Keep" onPress={() => setAsking(false)} plain />
              </>
            ) : (
              <Button label="Delete recording" onPress={() => setAsking(true)} plain />
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  map: { flex: 1 },
  attribution: { position: 'absolute', right: 0, bottom: 0 },
  panel: { gap: 12, paddingTop: 12, backgroundColor: 'white' },
  message: { color: 'black', fontSize: 15 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
