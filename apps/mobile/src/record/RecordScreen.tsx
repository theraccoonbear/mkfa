import { useMemo, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { recorder, type Access, type Fix } from '../../modules/recorder';
import { Attribution } from '../Attribution';
import { Button } from '../Button';
import { FacingLine } from '../facing/FacingLine';
import { useFacing } from '../facing/useFacing';
import { stopFollowing, useFollowed } from '../follow/followed';
import { FollowLine } from '../follow/FollowLine';
import { useProgress } from '../follow/useProgress';
import { formatRadius } from '../format';
import { AsRecordedCard } from '../history/AsRecorded';
import { RidesCard, RidesPanel } from '../history/Rides';
import { summarize } from '../history/summary';
import { UnreliableNotice } from '../history/UnreliableNotice';
import { linesOf } from '../history/view';
import { ParcelLine, useParcelHere } from '../land/ParcelHere';
import { Numbers } from '../Numbers';
import { TrackMap } from '../RouteMap';
import { readSetting, writeSetting } from '../setting';
import { useUnits } from '../units';
import { blockerOf, type Blocker } from './access';
import { AppLink } from './AppLink';
import { damagedText, isNews, markSeen } from './damaged';
import { elapsedMs } from './elapsed';
import type { Shown } from './read';
import { RecordingUnavailable } from './RecordingUnavailable';
import { beforeStart, cutOffBy, explanations, failure, notSaved } from './texts';
import { useFinished } from './useFinished';
import { useRecording } from './useRecording';
import { colours } from '../colours';

const EXPLAINED = 'recording-explained';

interface Ways {
  readonly openRecordings: () => void;
  /** To the map, where that is the first screen. */
  readonly openMap?: (() => void) | undefined;
}

export function RecordScreen({ openRecordings, openMap }: Ways) {
  return recorder.available ? (
    <Recorder openRecordings={openRecordings} openMap={openMap} />
  ) : (
    <RecordingUnavailable openRecordings={openRecordings} />
  );
}

function Recorder({ openRecordings, openMap }: Ways) {
  const insets = useSafeAreaInsets();
  const units = useUnits();
  const { state, shown, now, failed, act, show } = useRecording();
  const { view, pending } = useFinished(recorder, shown);
  const lines = useMemo(() => view && linesOf(view), [view]);
  const { choice, followed, refused } = useFollowed(recorder);
  const progress = useProgress(followed?.route, shown);
  const [blocked, setBlocked] = useState<{ by: Blocker; canAskAgain: boolean }>();
  const [notice, setNotice] = useState<string>();
  const [access, setAccess] = useState<Access>();
  const [room, setRoom] = useState(0);
  const [needed, setNeeded] = useState(0);

  const parcel = useParcelHere(
    state?.status === 'recording' && !state.elsewhere ? recent(shown) : undefined,
    now,
  );

  const facing = useFacing(state?.status === 'recording', shown?.last, now);

  /** Starts or resumes, once nothing is in the way. */
  const begin = (asked: boolean) =>
    act(async () => {
      setNotice(undefined);
      const answer = asked ? await recorder.requestAccess() : await recorder.access();
      setAccess(answer);
      if (asked) writeSetting(EXPLAINED, 'yes');
      const by = blockerOf(answer, asked, readSetting(EXPLAINED) !== undefined);
      setBlocked(by && { by, canAskAgain: answer.canAskAgain });
      if (by) return;
      // Asked again at each action: a second tap arrives after the first one has worked.
      const { status } = await recorder.state();
      if (status === 'idle') await recorder.start();
      else if (status !== 'recording') await recorder.resume();
    });
  const pause = () =>
    act(async () => {
      if ((await recorder.state()).status === 'recording') await recorder.pause();
    });
  const stop = () =>
    act(async () => {
      if ((await recorder.state()).status === 'idle') return;
      setBlocked(undefined);
      const id = await recorder.stop();
      stopFollowing();
      if (id === null) {
        setNotice('No position was received, so nothing was kept.');
        show(null);
        return;
      }
      show(await recorder.find(id));
      // Not awaited: if it fails or the app ends first, the list makes up for it.
      void summarize(recorder, id)
        .then((summary) => summary && recorder.saveSummary(id, summary))
        .catch(() => undefined);
    });
  /** The recording shown after Stop is let go, since it can be deleted there. */
  const openHistory = () => {
    openRecordings();
    setNotice(undefined);
    return act(async () => show(null));
  };

  if (!state) return failed ? <Text style={styles.failed}>{failure}</Text> : null;
  const { status, problem, elsewhere = false } = state;
  const running = status === 'recording';
  const damaged = isNews(state.damagedFiles);
  const accuracy = shown?.last?.accuracy ?? 0;
  const messages = [
    failed && failure,
    damaged && damagedText,
    ...(status === 'idle' && !blocked ? beforeStart : []),
    elsewhere &&
      'Another tab or window of this browser is recording this route. Pause or stop it there.',
    status === 'interrupted' && interruption(shown?.last?.time),
    problem === 'locationOff' && 'Location is switched off: nothing is being recorded.',
    problem === 'storage' && notSaved,
    problem === 'denied' &&
      'The browser no longer allows this page your location: nothing is being recorded.',
    problem === 'noPosition' &&
      'No position is arriving: nothing is being recorded until one does. This works best outdoors.',
    running && state.screenMayTurnOff && 'Keep the screen on: this browser does not do it for you.',
    running &&
      accuracy > ROUGH_M &&
      `The position is only accurate to about ${formatRadius(accuracy, units)}, so the route and its distance ` +
        'are not reliable. A phone outdoors does better than a computer.',
    running &&
      !problem &&
      !shown?.last &&
      'Waiting for the first position. This is quicker outdoors.',
    running &&
      access?.notifications === false &&
      'Notifications are off, so none shows that a recording is running.',
    pending &&
      shown &&
      shown.travel.fast.length > 0 &&
      'Working out which part of this recording was on foot…',
    refused &&
      'That route is not followed: its recording is shown as recorded, and only a route on foot can be followed.',
    blocked && explanations[blocked.by],
    notice,
  ].filter((message) => typeof message === 'string');

  return (
    <View style={styles.screen}>
      <View style={styles.map}>
        <TrackMap
          stretches={lines?.stretches ?? shown?.track.stretches ?? []}
          rides={lines?.rides}
          // The map is fitted once, so it waits until all that it will show is known.
          live={status !== 'idle' || pending}
          id={shown?.recording.id}
          parcels={parcel.outlines}
          followed={followed?.stretches ?? NOTHING}
          facing={facing}
          above={
            <View style={{ paddingTop: insets.top + 12 }} pointerEvents="box-none">
              {shown && (
                <View style={styles.numbers}>
                  {view && view.kind !== 'onFoot' && (
                    <Text style={styles.of}>
                      {view.kind === 'partOnFoot' ? 'On foot' : 'As recorded'}
                    </Text>
                  )}
                  <Numbers
                    distance={(view ?? shown).track.distance}
                    duration={
                      view?.duration ??
                      elapsedMs(shown.recording, running ? now : (shown.last?.time ?? 0))
                    }
                  />
                </View>
              )}
            </View>
          }
        />
        <View
          style={[styles.attribution, { marginLeft: insets.left, marginRight: insets.right }]}
          pointerEvents="box-none"
        >
          <Attribution />
        </View>
      </View>
      <ScrollView
        style={styles.below}
        onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.height)}
        onContentSizeChange={(_, height) => setNeeded(height)}
        contentContainerStyle={[
          styles.panel,
          // Otherwise large text would push the buttons out of view.
          needed > room + 1 && styles.buttonsFirst,
          {
            paddingLeft: insets.left + 12,
            paddingRight: insets.right + 12,
            paddingBottom: insets.bottom + 12,
          },
        ]}
      >
        <View style={styles.messages}>
          {shown && view?.kind === 'notOnFoot' && (
            <AsRecordedCard travel={shown.travel} chosen={false} />
          )}
          {view?.kind === 'partOnFoot' && (
            <>
              <RidesCard rides={view.rides} />
              <RidesPanel rides={view.rides} />
            </>
          )}
          {view?.kind === 'unreliable' && <UnreliableNotice />}
          {choice && !blocked && <FollowLine followed={followed} progress={progress} />}
          <FacingLine store={facing} />
          {messages.map((message) => (
            <Text key={message} style={[styles.message, message === damagedText && styles.notice]}>
              {message}
            </Text>
          ))}
          {status === 'idle' && !blocked && <AppLink />}
          {!blocked && !elsewhere && (
            <ParcelLine parcel={parcel} status={status} accuracy={accuracy} />
          )}
        </View>
        <View style={styles.buttons}>
          {blocked && <Remedy {...blocked} ask={() => begin(true)} />}
          {status === 'idle' && !blocked && (
            <Button label="Start" icon="start_recording" onPress={() => begin(false)} />
          )}
          {running && !elsewhere && <Button label="Pause" icon="pause" onPress={pause} plain />}
          {(status === 'paused' || status === 'interrupted') && !blocked && (
            <Button label="Resume" icon="start_recording" onPress={() => begin(false)} />
          )}
          {status !== 'idle' && !elsewhere && (
            <Button label="Stop" icon="stop" onPress={stop} plain={!running} />
          )}
          {blocked && <Button label="Not now" onPress={() => setBlocked(undefined)} plain />}
          {damaged && (
            <Button
              label="Hide the notice"
              onPress={() => act(async () => markSeen(state.damagedFiles))}
              plain
            />
          )}
          {!blocked && (
            <Button label="Recordings" icon="recordings_list" onPress={openHistory} plain />
          )}
          {!blocked && openMap && <Button label="Map" icon="map" onPress={openMap} plain />}
        </View>
      </ScrollView>
    </View>
  );
}

/** The last fix, unless it is from long before the recording was started or resumed. */
function recent(shown: Shown | undefined): Fix | undefined {
  const since = shown?.recording.segments.at(-1)?.startedAt ?? 0;
  return shown?.last && shown.last.time > since - 60_000 ? shown.last : undefined;
}

const NOTHING: readonly [] = [];

/** Metres from which on an accuracy is worth a warning. */
const ROUGH_M = 100;

function interruption(lastFix: number | undefined): string {
  const until = lastFix === undefined ? '' : ` at ${new Date(lastFix).toLocaleTimeString()}`;
  return (
    `The recording was interrupted${until}: ${cutOffBy}. ` +
    'What was recorded until then is kept. Resume or stop it.'
  );
}

/** The way out of what blocks a recording. */
function Remedy({ by, canAskAgain, ask }: { by: Blocker; canAskAgain: boolean; ask: () => void }) {
  if (by === 'noReceiver') return null;
  if (by === 'locationOff') {
    return <Button label="Location settings" onPress={() => recorder.openLocationSettings()} />;
  }
  if (by === 'ask') return <Button label="Continue" onPress={ask} />;
  // No page can open the settings of its browser, but asking again finds out what they say now.
  return canAskAgain || Platform.OS === 'web' ? (
    <Button label="Ask again" onPress={ask} />
  ) : (
    <Button label="App settings" onPress={() => Linking.openSettings()} />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  // At least as high as what lies on it: with large text the panel below gives way and scrolls.
  map: { flexGrow: 1 },
  failed: { marginTop: 96, textAlign: 'center' },
  numbers: {
    alignSelf: 'center',
    maxWidth: '94%',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colours.white,
  },
  of: { color: colours.nearBlack, fontSize: 14, textAlign: 'center' },
  attribution: { alignItems: 'flex-end' },
  below: { flexGrow: 0, backgroundColor: colours.white },
  panel: { gap: 12, paddingTop: 12 },
  buttonsFirst: { flexDirection: 'column-reverse' },
  messages: { gap: 12 },
  message: { color: colours.nearBlack, fontSize: 15 },
  notice: { padding: 12, borderRadius: 8, backgroundColor: colours.paleYellow },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
