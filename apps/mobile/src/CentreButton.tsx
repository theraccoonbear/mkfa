import { Pressable, StyleSheet, Text } from 'react-native';

/** Takes the map back to the position. It stands among what lies on the map, right above the notice. */
export function CentreButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={styles.button} onPress={onPress}>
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
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: 'white',
  },
  text: { color: '#a61e4d', fontSize: 16, fontWeight: '600' },
});
