import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Recording, Recordings } from '../../modules/recorder';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { dateAndTime } from '../format';
import { Header } from '../Header';
import { Numbers } from '../Numbers';
import { elapsedMs } from '../record/elapsed';
import { read, type Shown } from '../record/read';
import { SHARE_LABELS } from '../gpx/files';
import type { Format } from '../gpx/limits';
import { SharePanel } from '../gpx/SharePanel';
import { TrackMap } from '../RouteMap';
import { UnitsSwitch } from '../UnitsSwitch';
import { BreaksPanel } from './BreaksPanel';
import { AsRecordedCard, AsRecordedPanel } from './AsRecorded';
import { ExamplesNotice } from './ExamplesNotice';
import { ReceivedSwitch } from './ReceivedSwitch';
import { StatisticsPanel } from './StatisticsPanel';
import { UnreliableNotice } from './UnreliableNotice';
import { endsOnLine, useBreaks } from './useBreaks';
import { useStatistics } from './useStatistics';
import { colours } from '../colours';

/** One finished recording on the map, with its statistics. */
export function RecordingScreen({
  source,
  id,
  follow,
  back,
}: {
  source: Recordings;
  id: number;
  /** Absent where nothing can be recorded. */
  follow?: ((recording: Recording) => void) | undefined;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  // Beside the map instead of below it, or a turned phone has no height left for the route.
  const beside = width > height;
  const [shown, setShown] = useState<Shown>();
  const [message, setMessage] = useState<string | undefined>('Reading the recording…');
  const [asking, setAsking] = useState(false);
  const [sharing, setSharing] = useState<Format>();
  const [asReceived, setAsReceived] = useState(false);
  const notOnFoot = shown?.travel.notOnFoot ?? false;
  // The card of ADR-1168 takes precedence over the notice of ADR-1178.
  const unreliable = !notOnFoot && (shown?.unreliable ?? false);
  const asRecorded = notOnFoot || unreliable;
  // Those are for a route on foot, and a drive would ask for the ground along all of its way.
  const statistics = useStatistics(asRecorded ? undefined : shown);
  const breaks = useBreaks(source, shown);
  const stretches = (asReceived || asRecorded ? shown?.received : shown?.track)?.stretches;
  const gapEnds = useMemo(
    () => stretches && endsOnLine(breaks.listed, stretches),
    [breaks.listed, stretches],
  );
  const duration = shown ? elapsedMs(shown.recording, shown.recording.endedAt ?? 0) : 0;

  useEffect(() => {
    let left = false;
    const load = async () => {
      // An error is dropped: nothing about a recording belongs in a log.
      try {
        const recording = await source.find(id);
        const all = recording && (await read(source, recording, undefined, () => left));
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
      <ExamplesNotice source={source} />
      <View style={[styles.content, beside && styles.row]}>
        <View style={styles.map}>
          {shown && (
            <>
              <TrackMap
                // Fits the route again when the screen is turned.
                key={String(beside)}
                stretches={(asReceived || asRecorded ? shown.received : shown.track).stretches}
                gapEnds={gapEnds}
                corrected={asReceived ? shown : undefined}
                live={false}
                id={id}
                // Room for the notice above the route and for the credit below it.
                padding={{
                  top: 24 + 24 * fontScale,
                  right: 24,
                  bottom: 24 + 24 * fontScale,
                  left: 24,
                }}
                noticeTop={8}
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
          {shown && notOnFoot && !asking && !sharing && <AsRecordedCard travel={shown.travel} />}
          {unreliable && !asking && !sharing && <UnreliableNotice />}
          {/* They make room for the question, so that its buttons are seen with large text too. */}
          {shown && !((asking || sharing) && beside) && (
            <Numbers
              distance={(asRecorded ? shown.received : shown.track).distance}
              duration={duration}
            />
          )}
          {shown && !asRecorded && shown.fixes > 0 && !asking && !sharing && (
            <ReceivedSwitch shown={shown} on={asReceived} change={setAsReceived} />
          )}
          {shown && !asking && !sharing && (
            <BreaksPanel breaks={breaks} startedAt={shown.recording.startedAt} />
          )}
          {shown && statistics && !asking && !sharing && (
            <>
              <StatisticsPanel
                track={shown.track}
                duration={duration}
                listed={breaks.missing}
                statistics={statistics}
              />
              <UnitsSwitch />
            </>
          )}
          {shown && notOnFoot && !asking && !sharing && (
            <>
              <AsRecordedPanel track={shown.received} duration={duration} />
              <UnitsSwitch />
            </>
          )}
          {unreliable && !asking && !sharing && <UnitsSwitch />}
          {message !== undefined && <Text style={styles.message}>{message}</Text>}
          {asking && (
            <Text accessibilityLiveRegion="polite" style={styles.message}>
              Delete this recording for good?
            </Text>
          )}
          {shown && sharing && (
            <SharePanel
              source={source}
              recording={shown.recording}
              format={sharing}
              close={() => setSharing(undefined)}
            />
          )}
          {shown && !sharing && (
            <View style={styles.buttons}>
              {asking ? (
                <>
                  <Button label="Delete" icon="delete" onPress={remove} />
                  <Button label="Keep" onPress={() => setAsking(false)} plain />
                </>
              ) : (
                <>
                  {follow && !shown.unreliable && shown.fixes > 0 && (
                    <Button label="Follow this route" onPress={() => follow(shown.recording)} />
                  )}
                  <Button
                    label={SHARE_LABELS.gpx}
                    icon="share"
                    onPress={() => setSharing('gpx')}
                    plain
                  />
                  <Button
                    label={SHARE_LABELS.json}
                    icon="share"
                    onPress={() => setSharing('json')}
                    plain
                  />
                  <Button
                    label="Delete recording"
                    icon="delete"
                    onPress={() => setAsking(true)}
                    plain
                  />
                </>
              )}
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1 },
  row: { flexDirection: 'row' },
  map: { flex: 1 },
  attribution: { position: 'absolute', right: 0 },
  side: { flexGrow: 0, width: '42%', maxWidth: 400 },
  // A fixed share: the route is fitted into the map once, before the statistics are there.
  below: { flexGrow: 0, height: '58%' },
  panel: { gap: 12, paddingTop: 12 },
  message: { color: colours.nearBlack, fontSize: 15 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
