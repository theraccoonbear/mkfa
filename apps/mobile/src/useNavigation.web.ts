import { useEffect, useState } from 'react';
import { parentOf, pathOf, screenAt, type Navigation, type Screen } from './navigation';

// In the fragment, because a static site has no page at any other path.
const urlOf = (screen: Screen) => `#/${pathOf(screen)}`;
const current = () => screenAt(window.location.hash.replace(/^#\/?/, ''));

/** useNavigation for the browser: the screen is in the address, and its back button works. */
export function useNavigation(): Navigation {
  const [screen, setScreen] = useState(current);
  useEffect(() => {
    const follow = () => setScreen(current());
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);
  return {
    screen,
    open: (next) => {
      window.history.pushState({ from: urlOf(screen) }, '', urlOf(next));
      setScreen(next);
    },
    replace: (next) => {
      window.history.replaceState(window.history.state, '', urlOf(next));
      setScreen(next);
    },
    back: () => {
      const parent = parentOf(screen);
      if (!parent) return;
      if (window.history.state?.from === urlOf(parent)) return window.history.back();
      // Opened from a link: there is nothing of this app to go back to.
      window.history.replaceState(null, '', urlOf(parent));
      setScreen(parent);
    },
  };
}
