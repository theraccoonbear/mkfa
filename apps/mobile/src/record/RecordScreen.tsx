import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { recorder, type Access } from '../../modules/recorder';
import { Attribution } from '../Attribution';
import { TrackMap } from '../RouteMap';
import { blockerOf, explanations, type Blocker } from './access';
import { elapsedMs, formatDuration } from './elapsed';
import { RecordingUnavailable } from './RecordingUnavailable';
import { useRecording } from './useRecording';

export function RecordScreen() {
  return recorder.available ? <Recorder /> : <RecordingUnavailable />;
}

function Recorder() {
  const insets = useSafeAreaInsets();
  const { state, shown, now, failed, act, show } = useRecording();
  const [blocked, setBlocked] = useState<{ by: Blocker; canAskAgain: boolean }>();
  const [notice, setNotice] = useState<string>();
  const [access, setAccess] = useState<Access>();

  /** Starts or resumes, once nothing is in the way. */
  const begin = (asked: boolean) =>
    act(async () => {
      setNotice(undefined);
      const answer = asked ? await recorder.requestAccess() : await recorder.access();
      setAccess(answer);
      const by = blockerOf(answer, asked);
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
      if ((await recorder.stop()) === null) {
        setNotice('No position was received, so nothing was kept.');
        show(null);
      } else show(await recorder.lastFinished());
    });
  const showLast = () =>
    act(async () => {
      const last = await recorder.lastFinished();
      setNotice(last ? undefined : 'Nothing has been recorded yet.');
      show(last);
    });

  if (!state) return failed ? <Text style={styles.failed}>{FAILED}</Text> : null;
  const { status, problem } = state;
  const running = status === 'recording';
  const messages = [
    failed && FAILED,
    status === 'interrupted' && interruption(shown?.last?.time),
    problem === 'locationOff' && 'Location is switched off: nothing is being recorded.',
    problem === 'storage' &&
      'The route cannot be saved: nothing is being recorded. Is the storage full?',
    running &&
      !problem &&
      !shown?.last &&
      'Waiting for the first position. This is quicker outdoors.',
    running &&
      access?.notifications === false &&
      'Notifications are off, so none shows that a recording is running.',
    blocked && explanations[blocked.by],
    notice,
  ].filter((message) => typeof message === 'string');

  return (
    <View style={styles.screen}>
      <TrackMap
        stretches={shown?.track.stretches ?? []}
        live={status !== 'idle'}
        id={shown?.recording.id}
      />
      {shown && (
        <View style={[styles.numbers, { top: insets.top + 12 }]}>
          <Text style={styles.number}>{(shown.track.distance / 1000).toFixed(2)} km</Text>
          <Text style={styles.number}>
            {formatDuration(elapsedMs(shown.recording, running ? now : (shown.last?.time ?? 0)))}
          </Text>
        </View>
      )}
      <View style={styles.bottom}>
        <View style={styles.attribution}>
          <Attribution />
        </View>
        <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
          {messages.map((message) => (
            <Text key={message} style={styles.message}>
              {message}
            </Text>
          ))}
          <View style={styles.buttons}>
            {blocked && <Remedy {...blocked} ask={() => begin(true)} />}
            {status === 'idle' && !blocked && (
              <>
                <Button label="Start" onPress={() => begin(false)} />
                {!shown && <Button label="Show last recording" onPress={showLast} plain />}
              </>
            )}
            {running && <Button label="Pause" onPress={pause} plain />}
            {(status === 'paused' || status === 'interrupted') && !blocked && (
              <Button label="Resume" onPress={() => begin(false)} />
            )}
            {status !== 'idle' && <Button label="Stop" onPress={stop} plain={!running} />}
            {blocked && <Button label="Not now" onPress={() => setBlocked(undefined)} plain />}
          </View>
        </View>
      </View>
    </View>
  );
}

const FAILED = 'The recorder does not answer.';

function interruption(lastFix: number | undefined): string {
  const until = lastFix === undefined ? '' : ` at ${new Date(lastFix).toLocaleTimeString()}`;
  return (
    `The recording was interrupted${until}: the app was closed or the device restarted. ` +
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
  return canAskAgain ? (
    <Button label="Ask again" onPress={ask} />
  ) : (
    <Button label="App settings" onPress={() => Linking.openSettings()} />
  );
}

function Button({
  label,
  onPress,
  plain = false,
}: {
  label: string;
  onPress: () => unknown;
  plain?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      style={[styles.button, plain && styles.plainButton]}
      onPress={() => void onPress()}
    >
      <Text style={[styles.buttonText, plain && styles.plainButtonText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  failed: { marginTop: 96, textAlign: 'center' },
  numbers: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 24,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'white',
  },
  number: { color: 'black', fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  attribution: { alignSelf: 'flex-end' },
  panel: { gap: 12, padding: 12, backgroundColor: 'white' },
  message: { color: 'black', fontSize: 15 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  button: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#a61e4d',
    backgroundColor: '#a61e4d',
  },
  plainButton: { backgroundColor: 'white' },
  buttonText: { color: 'white', fontSize: 16, fontWeight: '600' },
  plainButtonText: { color: '#a61e4d' },
});
