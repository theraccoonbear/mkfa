import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';

/** The session, and the sign-in that is under way. */
export type Entry = 'session' | 'attempt';

export interface Vault {
  /** Undefined also when it cannot be read, which is as good as signed out. */
  readonly read: (entry: Entry) => Promise<string | undefined>;
  readonly write: (entry: Entry, value: string) => Promise<void>;
  readonly remove: (entry: Entry) => Promise<void>;
}

const keyOf = (entry: Entry) => `mkfa.${entry}`;

/** Encrypted with a key that does not leave the Android Keystore (ADR-1028). */
export const vault: Vault = {
  read: async (entry) => (await getItemAsync(keyOf(entry)).catch(() => null)) ?? undefined,
  write: (entry, value) => setItemAsync(keyOf(entry), value),
  remove: (entry) => deleteItemAsync(keyOf(entry)),
};
