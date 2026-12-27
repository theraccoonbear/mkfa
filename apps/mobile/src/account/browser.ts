import { getLinkingURL } from 'expo-linking';
import { openBrowserAsync } from 'expo-web-browser';
import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';

/** Where a sign-in returns to: a scheme of the app's own, declared in app.json (ADR-1028). */
export const returnAddress = () => 'io.github.theraccoonbear.mkfa:/signed-in';

/**
 * Opens the user's browser above the app, never a view of the app's own (RFC 8252). In the app's
 * own task: in a task of its own the next sign-in brings back the old page when Android has ended
 * the app under it, and opens nothing (ADR-1028).
 */
export async function openPage(url: string): Promise<void> {
  await openBrowserAsync(url, { createTask: false });
}

/** Calls `take`, if there is one, with the query of each return, also when that starts the app. */
export function useReturn(take: ((query: string) => void) | undefined): void {
  const wanted = take !== undefined;
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  useEffect(() => {
    if (!wanted) return;
    const visit = (url: string | null) => {
      const start = `${returnAddress()}?`;
      if (url?.startsWith(start)) latest.current?.(url.slice(start.length));
    };
    const subscription = Linking.addEventListener('url', ({ url }) => visit(url));
    // Not React Native's getInitialURL: when Android has ended the app under the browser, it gives
    // back the activity first and the return after that, before anything listens.
    visit(getLinkingURL());
    return () => subscription.remove();
  }, [wanted]);
}
