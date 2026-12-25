import { Linking, StyleSheet, Text } from 'react-native';
import { useMapDataShown } from './useMapStyle';

const credits = [
  { label: 'OpenFreeMap', url: 'https://openfreemap.org' },
  { label: '© OpenMapTiles', url: 'https://www.openmaptiles.org/' },
  { label: 'Data from OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' },
];

/** The credit the map data's licences require, always readable on screen (ADR-1004). */
export function Attribution() {
  if (!useMapDataShown()) return null;
  return (
    <Text style={styles.text}>
      {credits.map(({ label, url }, i) => (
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
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    color: 'black',
    fontSize: 12,
  },
  link: { color: '#0b4a8f' },
});
