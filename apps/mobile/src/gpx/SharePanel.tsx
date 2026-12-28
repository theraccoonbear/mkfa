import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Recording, Recordings } from '../../modules/recorder';
import { Button } from '../Button';
import { dateAndTime } from '../format';
import { writeRecording, type Contents } from './convert';
import { createExport, SHARE_NOW_LABEL, VERSIONS } from './files';
import type { FileExport, Format } from './limits';
import { colours } from '../colours';

/** Writes the file and says what is in it, before anybody else can get it. */
export function SharePanel({
  source,
  recording,
  format,
  close,
}: {
  source: Recordings;
  recording: Recording;
  format: Format;
  close: () => void;
}) {
  const [contents, setContents] = useState<Contents>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const tapped = useRef(false);
  const file = useRef<FileExport>(undefined);

  useEffect(() => {
    let left = false;
    const prepare = async () => {
      // An error is dropped: nothing about a recording belongs in a log.
      try {
        const created = createExport(recording.startedAt, format);
        file.current = created;
        const written = await writeRecording(source, recording, format, created.append, () => left);
        if (left) created.discard();
        else setContents(written);
      } catch {
        if (!left) setFailed('The file could not be written. Is the storage full?');
      }
    };
    void prepare();
    return () => {
      left = true;
      file.current?.discard();
    };
  }, [source, recording, format]);

  const share = async () => {
    // The state is only seen by the next tap after it has been drawn.
    if (tapped.current) return;
    tapped.current = true;
    setBusy(true);
    try {
      await file.current?.share();
      close();
    } catch {
      setFailed('The file could not be shared.');
    }
  };

  const [from, to] = contents?.times ?? [];
  return (
    <>
      <View accessibilityLiveRegion="polite" style={styles.lines}>
        {failed !== undefined && <Text style={styles.text}>{failed}</Text>}
        {!failed && !contents && <Text style={styles.text}>Writing the file…</Text>}
        {!failed && contents && (
          <>
            <Text style={styles.title}>The file will contain:</Text>
            <Text style={styles.text}>
              • the whole route on the map, with its start and end: {contents.points} points as
              received, not corrected
            </Text>
            {from !== undefined && to !== undefined && (
              <Text style={styles.text}>
                • the time of every point, from {dateAndTime(from)} to {dateAndTime(to)}
              </Text>
            )}
            {format === 'gpx' ? (
              <Text style={styles.text}>
                {contents.elevations ? '• elevations above sea level' : '• no elevations'}
              </Text>
            ) : (
              <>
                <Text style={styles.text}>
                  • accuracy, altitude and measured speed, where the device gave them
                </Text>
                <Text style={styles.text}>• the times of start, pauses and end</Text>
                {contents.events && (
                  <Text style={styles.text}>
                    • what can explain gaps, with times: location switched on or off, satellite
                    reception, battery saver, screen on or off, storage, and why the app was ended
                  </Text>
                )}
                <Text style={styles.text}>• {VERSIONS}</Text>
              </>
            )}
            <Text style={styles.text}>
              Whoever gets it can see where you were and when.
              {format === 'gpx' &&
                ' Accuracy and measured speed are left out. The line is split at pauses and where no ' +
                  'position arrived; other apps may show both as pauses.'}
            </Text>
          </>
        )}
      </View>
      <View style={styles.buttons}>
        {!failed && contents && !busy && <Button label={SHARE_NOW_LABEL} onPress={share} />}
        <Button label={failed ? 'Close' : 'Cancel'} onPress={close} plain />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  lines: { gap: 6 },
  title: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 15 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
