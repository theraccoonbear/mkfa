import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cleanUp } from '@mkfa/core';
import type { Recording, Recordings } from '../../modules/recorder';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { dateAndTime } from '../format';
import { Header } from '../Header';
import { Numbers } from '../Numbers';
import { read, type Shown } from '../record/read';
import { SHARE_LABELS } from '../gpx/files';
import type { Format } from '../gpx/limits';
import { SharePanel } from '../gpx/SharePanel';
import { TrackMap } from '../RouteMap';
import { UnitsSwitch } from '../UnitsSwitch';
import { BreaksPanel } from './BreaksPanel';
import { AsRecordedCard, AsRecordedPanel } from './AsRecorded';
import { type Choice, choiceOf, choose } from './choice';
import { CleanUpCard } from './CleanUpCard';
import { ExamplesNotice } from './ExamplesNotice';
import { ReceivedSwitch } from './ReceivedSwitch';
import { RidesCard, RidesPanel } from './Rides';
import { StatisticsPanel, Title } from './StatisticsPanel';
import { UnreliableNotice } from './UnreliableNotice';
import { endsOnLine, useBreaks } from './useBreaks';
import { useStatistics } from './useStatistics';
import { isOnFoot, linesOf, type View as RecordingView, viewOf } from './view';
import { colours } from '../colours';
import { reconsider } from '../follow/followed';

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
  const [choice, setChoice] = useState<Choice>();
  const [view, setView] = useState<RecordingView>();
  const [message, setMessage] = useState<string | undefined>('Reading the recording…');
  const [asking, setAsking] = useState(false);
  const [sharing, setSharing] = useState<Format>();
  const [asReceived, setAsReceived] = useState(false);
  const kind = view?.kind;
  const inParts = kind === 'partOnFoot';
  const onFoot = isOnFoot(kind);
  // One card at most: that of ADR-1168, or the notice of ADR-1178.
  const asRecorded = kind === 'notOnFoot' || kind === 'asRecorded';
  // Those are for a route on foot, and a drive would ask for the ground along all of its way.
  const statistics = useStatistics(onFoot ? view : undefined);
  // KFA applies to nothing else (ADR-1168).
  const cleaned = useMemo(
    () => (view && isOnFoot(view.kind) ? cleanUp(view.runs, view.track, view.times) : undefined),
    [view],
  );
  const breaks = useBreaks(source, shown, view?.times);
  const { stretches, rides } = useMemo(
    () => (view ? linesOf(view, asReceived) : { stretches: [], rides: [] }),
    [view, asReceived],
  );
  const gapEnds = useMemo(() => endsOnLine(breaks.listed, stretches), [breaks.listed, stretches]);

  useEffect(() => {
    let left = false;
    const load = async () => {
      // An error is dropped: nothing about a recording belongs in a log.
      try {
        const recording = await source.find(id);
        const all = recording && (await read(source, recording, undefined, () => left));
        if (left) return;
        setShown(all ?? undefined);
        setChoice(all ? choiceOf(all.recording) : undefined);
        if (!all) setMessage('This recording does not exist.');
      } catch {
        if (!left) setMessage('The recording cannot be read.');
      }
    };
    void load();
    return () => {
      left = true;
    };
  }, [source, id]);

  useEffect(() => {
    if (!shown) return;
    let left = false;
    // An error is dropped: nothing about a recording belongs in a log.
    viewOf(source, shown, choice, () => left).then(
      (found) => {
        if (left || !found) return;
        setView(found);
        setMessage(undefined);
      },
      () => !left && setMessage('The recording cannot be read.'),
    );
    return () => {
      left = true;
    };
  }, [source, shown, choice]);

  const decide = (next: Choice | undefined) => {
    if (!shown) return;
    choose(shown.recording, next);
    reconsider(shown.recording);
    setChoice(next);
    setAsReceived(false);
  };

  const remove = async () => {
    try {
      await source.remove(id);
      if (shown) choose(shown.recording, undefined);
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
          {view && (
            <>
              <TrackMap
                // Fits the route again when the screen is turned.
                key={String(beside)}
                stretches={stretches}
                rides={rides}
                gapEnds={gapEnds}
                corrected={asReceived ? view : undefined}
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
          {shown && asRecorded && !asking && !sharing && (
            <AsRecordedCard travel={shown.travel} chosen={kind === 'asRecorded'} />
          )}
          {view && inParts && !asking && !sharing && (
            <>
              <RidesCard rides={view.rides} />
              <Title>On foot</Title>
            </>
          )}
          {kind === 'unreliable' && !asking && !sharing && <UnreliableNotice />}
          {/* They make room for the question, so that its buttons are seen with large text too. */}
          {view && !((asking || sharing) && beside) && (
            <Numbers distance={view.track.distance} duration={view.duration} />
          )}
          {view && inParts && !asking && !sharing && <RidesPanel rides={view.rides} />}
          {view && cleaned && !asking && !sharing && (
            <CleanUpCard found={cleaned} startedAt={view.recording.startedAt} />
          )}
          {view && onFoot && view.fixes > 0 && !asking && !sharing && (
            <ReceivedSwitch shown={view} on={asReceived} change={setAsReceived} />
          )}
          {view && !asking && !sharing && (
            <BreaksPanel breaks={breaks} startedAt={view.recording.startedAt} inParts={inParts} />
          )}
          {view && statistics && !asking && !sharing && (
            <>
              <StatisticsPanel
                track={view.track}
                duration={view.duration}
                listed={breaks.missing}
                statistics={statistics}
              />
              <UnitsSwitch />
            </>
          )}
          {view && asRecorded && !asking && !sharing && (
            <>
              <AsRecordedPanel
                track={view.received}
                duration={view.duration}
                listed={breaks.missing}
              />
              <UnitsSwitch />
            </>
          )}
          {kind === 'unreliable' && !asking && !sharing && <UnitsSwitch />}
          {view && choice === 'onFoot' && !asking && !sharing && (
            <Text style={styles.message}>You said that all of this was on foot.</Text>
          )}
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
                  {follow && view && onFoot && view.fixes > 0 && (
                    <Button
                      label={inParts ? 'Follow the part on foot' : 'Follow this route'}
                      onPress={() => follow(shown.recording)}
                    />
                  )}
                  {view && view.fixes > 0 && (
                    <ChoiceButtons kind={view.kind} choice={choice} decide={decide} />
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

/** What was found can be wrong, so the user has the last word (ADR-1168). */
function ChoiceButtons({
  kind,
  choice,
  decide,
}: {
  kind: RecordingView['kind'];
  choice: Choice | undefined;
  decide: (choice: Choice | undefined) => void;
}) {
  if (choice) return <Button label="Undo this choice" onPress={() => decide(undefined)} plain />;
  return (
    <>
      {(kind === 'notOnFoot' || kind === 'partOnFoot') && (
        <Button label="This was on foot" onPress={() => decide('onFoot')} plain />
      )}
      {(kind === 'onFoot' || kind === 'partOnFoot') && (
        <Button label="Show as recorded" onPress={() => decide('asRecorded')} plain />
      )}
    </>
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
