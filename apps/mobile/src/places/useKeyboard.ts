import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** How much of the bottom of the screen the keyboard covers: Android draws it over the app. */
export function useKeyboard(): number {
  const { bottom } = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) =>
        setHeight(endCoordinates.height),
      ),
      Keyboard.addListener('keyboardDidHide', () => setHeight(0)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  // Its height is counted from the bar at the bottom.
  return height > 0 ? height + bottom : 0;
}
