import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MapState } from './useMapStyle';

const notices = {
  ok: undefined,
  gaps: 'Parts of the map are not available.',
  plain: 'The map is not available.',
};

/** Says that map data is missing, above the credit and away from the numbers. */
export function MapNotice({ state }: { state: MapState }) {
  const insets = useSafeAreaInsets();
  const notice = notices[state];
  useEffect(() => {
    // Does nothing in a browser, which reads the live region instead.
    if (notice) AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);
  return (
    <View
      pointerEvents="none"
      style={[styles.place, { bottom: insets.bottom + 36 }]}
      {...(Platform.OS === 'web' && { 'aria-live': 'polite' })}
    >
      {notice && <Text style={styles.notice}>{notice}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  notice: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'white',
    color: 'black',
    fontSize: 14,
  },
});
