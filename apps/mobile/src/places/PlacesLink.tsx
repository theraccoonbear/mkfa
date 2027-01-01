import { Pressable, StyleSheet, Text } from 'react-native';
import { colours } from '../colours';

/** On the map: the one way to the saved places. */
export const PlacesLink = ({ open }: { open: () => void }) => (
  <Pressable accessibilityRole="button" style={styles.link} onPress={open}>
    <Text style={styles.text}>Saved places</Text>
  </Pressable>
);

const styles = StyleSheet.create({
  link: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: colours.white,
  },
  text: { color: colours.raspberry, fontSize: 16, fontWeight: '600' },
});
