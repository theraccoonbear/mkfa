import { memo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FinishedRecording, Recordings } from '../../modules/recorder';
import { Button } from '../Button';
import { dateAndTime, formatDistance, spokenDistance, spokenDuration } from '../format';
import { Header } from '../Header';
import { Illustration } from '../Illustration';
import { damagedText } from '../record/damaged';
import { formatDuration } from '../record/elapsed';
import { useUnits } from '../units';
import { UnitsSwitch } from '../UnitsSwitch';
import { ExamplesNotice } from './ExamplesNotice';
import { noteOf } from './summary';
import { useHistory } from './useHistory';
import { colours } from '../colours';

/** The finished recordings, newest first. `covered` means that another screen lies on this one. */
export function RecordingsScreen({
  source,
  covered,
  open,
  openExamples,
  openFile,
  openAbout,
  back,
  openRecorder = back,
}: {
  source: Recordings;
  covered: boolean;
  open: (id: number) => void;
  /** Offered while there are no recordings. */
  openExamples?: (() => void) | undefined;
  /** Lets the user choose a GPX file. */
  openFile?: (() => void) | undefined;
  /** To the screen about the app. */
  openAbout?: () => void;
  /** To the unfinished recording. */
  openRecorder?: () => void;
  back: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { list, unfinished, damaged, failed } = useHistory(source, !covered);
  const about = openAbout && <Button label="About mkfa" onPress={openAbout} plain />;
  return (
    <View style={styles.screen}>
      <Header title="Recordings" back={back} />
      <ExamplesNotice source={source} />
      {failed && <Text style={styles.message}>The recordings cannot be read.</Text>}
      {/* A report of that needs the build, which is on the About screen. */}
      {failed && !list && about && <View style={styles.actions}>{about}</View>}
      {list && (
        <FlatList
          data={list}
          keyExtractor={({ id }) => String(id)}
          renderItem={({ item }) => <Row recording={item} open={open} />}
          ItemSeparatorComponent={Separator}
          ListHeaderComponent={
            <>
              <View style={styles.actions}>
                <UnitsSwitch />
                {openFile && <Button label="Open GPX file" onPress={openFile} plain />}
                {about}
              </View>
              {damaged && <Text style={[styles.message, styles.notice]}>{damagedText}</Text>}
              {unfinished && (
                <View style={styles.unfinished}>
                  <Text style={styles.text}>
                    One recording is not finished. It is listed here once it is stopped.
                  </Text>
                  <Button label="Show it" onPress={openRecorder} plain />
                </View>
              )}
            </>
          }
          ListEmptyComponent={
            <>
              <Illustration name="empty-recordings" style={styles.illustration} />
              <Text style={styles.message}>There are no recordings yet.</Text>
              {openExamples && (
                <View style={styles.examples}>
                  <Button label="Show made-up examples" onPress={openExamples} plain />
                </View>
              )}
            </>
          }
          contentContainerStyle={{
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingBottom: insets.bottom,
          }}
        />
      )}
    </View>
  );
}

const NOTES = {
  partOnFoot: 'The part on foot',
  notOnFoot: 'Not on foot',
  asRecorded: 'As recorded',
} as const;

const Row = memo(function Row({
  recording: { id, startedAt, summary },
  open,
}: {
  recording: FinishedRecording;
  open: (id: number) => void;
}) {
  const units = useUnits();
  const date = dateAndTime(startedAt);
  const kind = summary && noteOf(summary);
  const note = kind && NOTES[kind];
  const spoken = summary
    ? [
        spokenDistance(summary.distance, units),
        spokenDuration(summary.duration),
        ...(note ? [note.toLowerCase()] : []),
      ].join(', ')
    : 'distance not calculated yet';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${date}, ${spoken}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => open(id)}
    >
      <Text style={styles.date}>{date}</Text>
      <View style={styles.numbers}>
        <Text style={styles.text}>
          {summary ? formatDistance(summary.distance, units) : 'Calculating…'}
        </Text>
        {summary && <Text style={styles.text}>{formatDuration(summary.duration)}</Text>}
      </View>
      {note && <Text style={styles.note}>{note}</Text>}
    </Pressable>
  );
}, sameRow);

/** `open` is another function each time but always does the same. */
function sameRow(a: { recording: FinishedRecording }, b: { recording: FinishedRecording }) {
  return (
    a.recording.id === b.recording.id &&
    a.recording.startedAt === b.recording.startedAt &&
    a.recording.summary?.version === b.recording.summary?.version &&
    a.recording.summary?.distance === b.recording.summary?.distance &&
    a.recording.summary?.duration === b.recording.summary?.duration
  );
}

const Separator = () => <View style={styles.separator} />;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  message: { padding: 16, color: colours.nearBlack, fontSize: 16 },
  notice: { backgroundColor: colours.paleYellow },
  illustration: { alignSelf: 'center', width: 240, height: 240, marginTop: 16 },
  examples: { flexDirection: 'row', paddingHorizontal: 16 },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  unfinished: { gap: 12, padding: 16, backgroundColor: colours.topoPaper },
  row: {
    minHeight: 64,
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  pressed: { backgroundColor: colours.topoPaper },
  date: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 },
  text: { color: colours.nearBlack, fontSize: 16, fontVariant: ['tabular-nums'] },
  note: { color: colours.gray, fontSize: 14 },
  separator: { height: 1, backgroundColor: colours.lightContour },
});
