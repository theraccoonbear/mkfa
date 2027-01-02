import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { colours } from '../colours';
import { readLicence } from '../places/data';
import { PLACE_LICENCES, type Licence } from './links';

/** The licences of the place data, in full and without a connection, where the app has that data. */
export const LicenceTexts = () =>
  Platform.OS === 'android' && (
    <View>
      {PLACE_LICENCES.map((licence) => (
        <LicenceText key={licence.file} licence={licence} />
      ))}
    </View>
  );

function LicenceText({ licence: { label, file } }: { licence: Licence }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string>();
  const press = () => {
    setOpen(!open);
    if (text === undefined) {
      readLicence(file).then(setText, () => setText('The text cannot be read.'));
    }
  };
  return (
    <View>
      <Text
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.button}
        onPress={press}
      >
        {label}
      </Text>
      {open &&
        text !== undefined &&
        // One view for each paragraph, which a screen reader can go through.
        text
          .trim()
          .split(/\n\s*\n/)
          .map((paragraph, i) => (
            <Text key={i} selectable style={styles.paragraph}>
              {paragraph}
            </Text>
          ))}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'flex-start', paddingVertical: 14, color: colours.raspberry, fontSize: 16 },
  paragraph: { marginBottom: 12, color: colours.nearBlack, fontSize: 14 },
});
