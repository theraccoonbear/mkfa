import { StyleSheet, Text } from 'react-native';
import { recorder, type Recordings } from '../../modules/recorder';
import { examples } from './examples';
import { colours } from '../colours';

/** Says that the recordings are made up, where they are. */
export function ExamplesNotice({ source }: { source: Recordings }) {
  if (source !== examples) return null;
  return (
    <Text style={styles.notice}>
      {recorder.available
        ? 'Examples: these recordings are made up, to show what yours will look like.'
        : 'Examples: these recordings are made up, because nothing can be recorded here. Files you ' +
          'open are added for now only.'}
    </Text>
  );
}

const styles = StyleSheet.create({
  notice: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colours.paleYellow,
    color: colours.nearBlack,
    fontSize: 14,
  },
});
