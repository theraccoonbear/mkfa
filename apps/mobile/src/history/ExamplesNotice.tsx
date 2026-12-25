import { StyleSheet, Text } from 'react-native';
import { recorder } from '../../modules/recorder';

/** Says that the recordings are made up, where there are no others. */
export function ExamplesNotice() {
  if (recorder.available) return null;
  return (
    <Text style={styles.notice}>
      Examples: these recordings are made up, because nothing can be recorded here. Files you open
      are added for now only.
    </Text>
  );
}

const styles = StyleSheet.create({
  notice: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#fff3bf',
    color: 'black',
    fontSize: 14,
  },
});
