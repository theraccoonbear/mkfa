import { Pressable, StyleSheet, Text } from 'react-native';
import { colours } from './colours';
import { Icon } from './Icon';

/** Takes the map back to the position. It stands among what lies on the map, right above the notice. */
export function CentreButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={styles.button} onPress={onPress}>
      <Icon name="my_location" size={22} colour={colours.raspberry} />
      <Text style={styles.text}>My position</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    marginTop: 'auto',
    alignSelf: 'flex-end',
    marginRight: 12,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: colours.white,
  },
  text: { color: colours.raspberry, fontSize: 16, fontWeight: '600' },
});
