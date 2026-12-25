import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { useEffect, useRef } from 'react';
import { Linking, Platform } from 'react-native';
import { fileAt } from './files';
import type { GpxFile } from './limits';

/** The address of the file in what another app has sent, if there is one. */
function fileIn(url: string): string | undefined {
  // Only copies that the system has made for this app; another app cannot name a path.
  if (Platform.OS === 'ios') return /^file:.*\/Inbox\/[^/]+$/.test(url) ? url : undefined;
  // "Open with" gives the address itself. For "Share", expo-sharing gives an address
  // without content, and what was shared beside it.
  if (url.startsWith('content:')) return url;
  if (!url.startsWith('mkfa://expo-sharing')) return undefined;
  const shared = getSharedPayloads().map(({ value }) => value);
  clearSharedPayloads();
  return shared.find((value) => value.startsWith('content:'));
}

/** Calls `open` for each file that another app opens with this one or shares with it. */
export function useIncomingFile(open: (file: GpxFile) => void): void {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    const take = (url: string | null | undefined) => {
      const uri = url ? fileIn(url) : undefined;
      if (uri !== undefined) latest.current(fileAt(uri));
    };
    Linking.getInitialURL()
      .then(take)
      .catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => take(url));
    return () => subscription.remove();
  }, []);
}
