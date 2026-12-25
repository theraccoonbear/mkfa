import { StyleSheet, Text } from 'react-native';
import type { Recordings } from '../../modules/recorder';
import { examples } from './examples';

/** Says that the recordings are made up, where they are. */
export function ExamplesNotice({ source }: { source: Recordings }) {
  if (source !== examples) return null;
  return (
    <Text style={styles.notice}>
      Examples: these recordings are made up, to show what yours will look like.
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
