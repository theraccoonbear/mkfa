import { Pressable, StyleSheet, Text } from 'react-native';

export function Button({
  label,
  onPress,
  plain = false,
}: {
  label: string;
  onPress: () => unknown;
  plain?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      style={[styles.button, plain && styles.plainButton]}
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
    minHeight: 48,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#a61e4d',
    backgroundColor: '#a61e4d',
  },
  plainButton: { backgroundColor: 'white' },
  buttonText: { color: 'white', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  plainButtonText: { color: '#a61e4d' },
});
