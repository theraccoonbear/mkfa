import { Pressable, StyleSheet, Text } from 'react-native';

/** The only place that leads to signing in: below the list of recordings (ADR-1028). */
export function AccountLink({ open }: { open: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={styles.link} onPress={open}>
      <Text style={styles.text}>Account</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  text: { color: '#0b4a8f', fontSize: 15 },
});
