import { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import { HOME, parentOf, type Navigation, type Screen } from './navigation';

/** The current screen. Android's back button leaves the app only on the first one. */
export function useNavigation(): Navigation {
  const [screen, open] = useState<Screen>(HOME);
  const parent = parentOf(screen);
  const back = useCallback(() => {
    if (parent) open(parent);
    return parent !== undefined;
  }, [parent]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', back);
    return () => subscription.remove();
  }, [back]);
  return { screen, open, replace: open, back };
}
