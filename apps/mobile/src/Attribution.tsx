import { Linking, StyleSheet, Text } from 'react-native';
import { useMapDataShown } from './useMapStyle';
import { colours, withOpacity } from './colours';

export const MAP_CREDITS = [
  { label: 'OpenFreeMap', url: 'https://openfreemap.org' },
  { label: '© OpenMapTiles', url: 'https://www.openmaptiles.org/' },
  { label: 'Data from OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' },
];

/** The credit the map data's licences require, always readable on screen (ADR-1004). */
export function Attribution() {
  if (!useMapDataShown()) return null;
  return (
    <Text style={styles.text}>
      {MAP_CREDITS.map(({ label, url }, i) => (
        <Text key={url}>
          {i > 0 && ' '}
          <Text accessibilityRole="link" style={styles.link} onPress={() => Linking.openURL(url)}>
            {label}
          </Text>
        </Text>
      ))}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    backgroundColor: withOpacity(colours.white, 0.85),
    color: colours.nearBlack,
    fontSize: 12,
  },
  link: { color: colours.link },
});
