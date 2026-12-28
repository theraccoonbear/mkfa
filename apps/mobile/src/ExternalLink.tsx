import { Linking, Text, type StyleProp, type TextStyle } from 'react-native';

export interface ExternalLinkProps {
  readonly label: string;
  readonly url: string;
  readonly style?: StyleProp<TextStyle>;
}

/** A link to a page outside the app, which opens in the browser of the phone. */
export function ExternalLink({ label, url, style }: ExternalLinkProps) {
  return (
    <Text accessibilityRole="link" style={style} onPress={() => Linking.openURL(url)}>
      {label}
    </Text>
  );
}
