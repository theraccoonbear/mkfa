import { StyleSheet, Text } from 'react-native';
import { colours } from '../colours';
import { count } from '../format';
import { useLookup } from './lookup';

/** What the lookup of kinds is doing, while there is something to say. */
export function LookupNotice() {
  const lookup = useLookup();
  if (lookup.state === 'idle') return null;
  return (
    <Text style={styles.text}>
      {lookup.state === 'running'
        ? `Looking up kinds and positions on this phone: ${count(lookup.left, 'place')} left. You can go on using the app.`
        : 'Kinds and positions could not be looked up. Open this screen again to try once more.'}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { paddingHorizontal: 16, paddingVertical: 12, color: colours.gray, fontSize: 14 },
});
