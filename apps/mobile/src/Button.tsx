import { Pressable, StyleSheet, Text } from 'react-native';
import { colours } from './colours';

export function Button({
  label,
  onPress,
  plain = false,
  narrow = false,
}: {
  label: string;
  onPress: () => unknown;
  plain?: boolean;
  /** Little space beside the label, for three in a row on a phone. */
  narrow?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      style={[styles.button, plain && styles.plainButton, narrow && styles.narrow]}
      onPress={() => void onPress()}
    >
      <Text style={[styles.buttonText, plain && styles.plainButtonText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 56,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colours.raspberry,
    backgroundColor: colours.raspberry,
  },
  narrow: { paddingHorizontal: 8 },
  plainButton: { backgroundColor: colours.white },
  buttonText: { color: colours.white, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  plainButtonText: { color: colours.raspberry },
});
