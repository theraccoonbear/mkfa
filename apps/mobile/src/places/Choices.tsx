import type { Mode } from '@mkfa/core/saved-places';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colours } from '../colours';

/**
 * Things of which several can be chosen. Only with two or more chosen does it ask whether any or
 * all of them have to fit.
 */
export function Choices<T extends string | number>({
  title,
  options,
  chosen,
  choose,
  mode,
  setMode,
  modes,
  none,
}: {
  title: string;
  options: readonly { readonly value: T; readonly label: string }[];
  chosen: ReadonlySet<T>;
  choose: (chosen: ReadonlySet<T>) => void;
  mode: Mode;
  setMode: (mode: Mode) => void;
  modes: Readonly<Record<Mode, string>>;
  /** What it means that nothing is chosen. */
  none: string;
}) {
  return (
    <View style={styles.group}>
      <Text role="heading" aria-level={2} style={styles.title}>
        {title}
      </Text>
      <View style={styles.options}>
        {options.map(({ value, label }) => (
          <Chip
            key={value}
            role="checkbox"
            label={label}
            checked={chosen.has(value)}
            press={() => {
              const next = new Set(chosen);
              if (!next.delete(value)) next.add(value);
              choose(next);
            }}
          />
        ))}
      </View>
      {chosen.size === 0 && <Text style={styles.none}>{none}</Text>}
      {chosen.size > 1 && (
        <View accessibilityRole="radiogroup" accessibilityLabel={title} style={styles.options}>
          {(['any', 'all'] as const).map((value) => (
            <Chip
              key={value}
              role="radio"
              label={modes[value]}
              checked={mode === value}
              press={() => setMode(value)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** Not by its colour alone: a chosen one also has a mark. */
export function Chip({
  role,
  label,
  checked,
  press,
}: {
  role: 'checkbox' | 'radio';
  label: string;
  checked: boolean;
  press: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      aria-checked={checked}
      style={[styles.chip, role === 'radio' && styles.radio, checked && styles.checked]}
      onPress={press}
    >
      <Text style={[styles.text, checked && styles.checkedText]}>
        {checked ? `✓ ${label}` : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  title: { color: colours.nearBlack, fontSize: 16, fontWeight: '600' },
  none: { color: colours.gray, fontSize: 14 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colours.raspberry,
    backgroundColor: colours.white,
  },
  radio: { borderRadius: 8 },
  checked: { backgroundColor: colours.raspberry },
  text: { color: colours.raspberry, fontSize: 16 },
  checkedText: { color: colours.white },
});
