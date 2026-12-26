import { Image, Pressable, StyleSheet, Text } from 'react-native';
import googleLogo from '../../assets/google-g.png';
import type { Provider } from './api';

export const NAMES: Record<Provider, string> = {
  google: 'Google',
  facebook: 'Facebook',
  github: 'GitHub',
};

/** With the wording and the colours that the provider asks for (ADR-1028). */
export function ProviderButton({ provider, onPress }: { provider: Provider; onPress: () => void }) {
  const { button, text } = looks[provider];
  return (
    <Pressable accessibilityRole="button" style={[styles.button, button]} onPress={onPress}>
      {provider === 'google' && <Image source={googleLogo} style={styles.logo} />}
      <Text style={[styles.text, text]}>Continue with {NAMES[provider]}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  logo: { width: 20, height: 20 },
  text: { flexShrink: 1, fontSize: 16, fontWeight: '600', textAlign: 'center' },
});

const looks = {
  google: StyleSheet.create({
    button: { backgroundColor: '#ffffff', borderColor: '#747775' },
    text: { color: '#1f1f1f' },
  }),
  facebook: StyleSheet.create({
    button: { backgroundColor: '#1877f2', borderColor: '#1877f2' },
    text: { color: '#ffffff' },
  }),
  github: StyleSheet.create({
    button: { backgroundColor: '#000000', borderColor: '#000000' },
    text: { color: '#ffffff' },
  }),
};
