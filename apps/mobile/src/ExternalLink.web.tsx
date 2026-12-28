import { Text } from 'react-native';
import type { ExternalLinkProps } from './ExternalLink';

/** A real link, so that the keyboard reaches it, and one that does not tell where it was opened. */
export function ExternalLink({ label, url, style }: ExternalLinkProps) {
  // Of react-native-web, and unknown to the types of React Native.
  const link = { href: url, hrefAttrs: { target: '_blank', rel: 'noreferrer' } };
  return (
    <Text accessibilityRole="link" style={style} {...link}>
      {label}
    </Text>
  );
}
