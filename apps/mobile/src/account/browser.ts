import { openBrowserAsync } from 'expo-web-browser';
import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';

/** Where a sign-in returns to: a scheme of the app's own, declared in app.json (ADR-1028). */
export const returnAddress = () => 'io.github.theraccoonbear.mkfa:/signed-in';

/** Opens the user's browser above the app, never a view of the app's own (RFC 8252). */
export async function openPage(url: string): Promise<void> {
  await openBrowserAsync(url);
}

/** Calls `take` with the query of each return, also when that starts the app. */
export function useReturn(take: (query: string) => void): void {
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  useEffect(() => {
    const visit = (url: string | null | undefined) => {
      const start = `${returnAddress()}?`;
      if (url?.startsWith(start)) latest.current(url.slice(start.length));
    };
    Linking.getInitialURL()
      .then(visit)
      .catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => visit(url));
    return () => subscription.remove();
  }, []);
}
