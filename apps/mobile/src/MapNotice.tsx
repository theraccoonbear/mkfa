import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Illustration } from './Illustration';
import type { MapState } from './useMapStyle';
import { colours } from './colours';

const notices = {
  ok: undefined,
  gaps: 'Parts of the map are not available.',
  plain: 'The map is not available.',
};

/** What the maps say now: several screens can have one, and a loss is announced once. */
const said = new Map<object, string>();

/**
 * Says that map data is missing, above the credit and away from the numbers, or at the `top`.
 * With `between` it takes its place among the views around it instead of lying over them.
 */
export function MapNotice({
  state,
  bottom = 36,
  top,
  between = false,
}: {
  state: MapState;
  bottom?: number | undefined;
  top?: number | undefined;
  between?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const notice = notices[state];
  useEffect(() => {
    if (!notice) return;
    // Does nothing in a browser, which reads the live region instead.
    if (![...said.values()].includes(notice)) AccessibilityInfo.announceForAccessibility(notice);
    const map = {};
    said.set(map, notice);
    return () => void said.delete(map);
  }, [notice]);
  return (
    <View
      pointerEvents="none"
      style={
        between
          ? styles.between
          : [styles.place, top === undefined ? { bottom: insets.bottom + bottom } : { top }]
      }
      {...(Platform.OS === 'web' && { 'aria-live': 'polite' })}
    >
      {notice && <Text style={styles.notice}>{notice}</Text>}
    </View>
  );
}

/**
 * The kit's picture for no signal, in the middle of a map without data. It would hide what is
 * drawn there, so it shows only while the map is `empty` (ADR-1146).
 */
export function NoSignal({ state, empty }: { state: MapState; empty: boolean }) {
  if (state !== 'plain' || !empty) return null;
  return (
    <View pointerEvents="none" style={styles.middle}>
      <Illustration name="no-signal" style={styles.illustration} />
    </View>
  );
}

/** Whether none of these has anything to draw. */
export const nothingIn = (...lists: (readonly unknown[] | undefined)[]) =>
  lists.every((list) => !list?.length);

const styles = StyleSheet.create({
  middle: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Smaller on a map that is less high.
  illustration: { height: '100%', maxHeight: 240, aspectRatio: 1 },
  place: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  between: { marginHorizontal: 16, alignItems: 'center' },
  notice: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colours.white,
    color: colours.nearBlack,
    fontSize: 14,
  },
});
