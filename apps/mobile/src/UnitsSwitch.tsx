import { Pressable, StyleSheet, Text, View } from 'react-native';
import { setUnits, useUnits, type Units } from './units';
import { colours } from './colours';

const choices: readonly { value: Units; label: string }[] = [
  { value: 'km', label: 'Kilometres' },
  { value: 'mi', label: 'Miles' },
];

/** The setting for every distance in the app. */
export function UnitsSwitch() {
  const units = useUnits();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Units" style={styles.group}>
      {choices.map(({ value, label }) => {
        const chosen = value === units;
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            aria-checked={chosen}
            style={[styles.choice, chosen && styles.chosen]}
            onPress={() => setUnits(value)}
          >
            <Text style={[styles.text, chosen && styles.chosenText]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colours.raspberry,
    overflow: 'hidden',
  },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  chosen: { backgroundColor: colours.raspberry },
  text: { color: colours.raspberry, fontSize: 16, fontWeight: '600' },
  chosenText: { color: colours.white },
});
