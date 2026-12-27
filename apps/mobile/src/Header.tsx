import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colours } from './colours';

/** The title of a screen, with the way back to its parent. */
export function Header({ title, back }: { title: string; back: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.header,
        { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={styles.back}
        onPress={back}
      >
        <Text style={styles.arrow}>←</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: colours.white },
  back: { minWidth: 56, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  arrow: { color: colours.raspberry, fontSize: 24 },
  title: {
    flex: 1,
    paddingRight: 12,
    paddingVertical: 8,
    color: colours.nearBlack,
    fontSize: 18,
    fontWeight: '600',
  },
});
