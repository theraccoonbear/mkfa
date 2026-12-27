import { Pressable, StyleSheet, Text } from 'react-native';
import { useKept } from './useKept';

/** On the map: to the screen with the kept maps. It says how far a download is. */
export function KeptLink({ open }: { open: () => void }) {
  const loading = useKept().find(({ state }) => state === 'loading');
  return (
    <Pressable accessibilityRole="button" style={styles.link} onPress={open}>
      <Text style={styles.text}>
        Offline maps{loading && `: ${Math.floor(loading.share * 100)}%`}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: 'white',
  },
  text: { color: '#a61e4d', fontSize: 16, fontWeight: '600' },
});
