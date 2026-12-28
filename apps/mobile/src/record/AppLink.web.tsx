import { Linking, StyleSheet, Text } from 'react-native';
import { colours } from '../colours';

/** Always the newest build (ADR-1106). */
const RELEASE = 'https://github.com/theraccoonbear/mkfa/releases/latest';

/** To what records with a locked phone. */
export function AppLink() {
  return (
    <Text accessibilityRole="link" style={styles.link} onPress={() => Linking.openURL(RELEASE)}>
      Get the Android app
    </Text>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start', paddingVertical: 12, color: colours.link, fontSize: 15 },
});
