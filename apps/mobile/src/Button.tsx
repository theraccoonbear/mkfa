import { Pressable, StyleSheet, Text } from 'react-native';
import { colours } from './colours';
import { Icon, type IconName } from './Icon';

export function Button({
  label,
  onPress,
  plain = false,
  narrow = false,
  icon,
}: {
  label: string;
  onPress: () => unknown;
  plain?: boolean;
  /** Little space beside the label, for three in a row on a phone. */
  narrow?: boolean;
  /** Shown before the label, or above it when narrow; the label stays what is read out. */
  icon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      style={[
        styles.button,
        plain && styles.plainButton,
        narrow && styles.narrow,
        icon && (narrow ? styles.stacked : styles.inline),
      ]}
      onPress={() => void onPress()}
    >
      {icon && (
        <Icon
          name={icon}
          size={narrow ? 20 : 22}
          colour={plain ? colours.raspberry : colours.white}
        />
      )}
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
  inline: { flexDirection: 'row', gap: 8 },
  stacked: { gap: 2 },
  plainButton: { backgroundColor: colours.white },
  buttonText: { color: colours.white, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  plainButtonText: { color: colours.raspberry },
});
