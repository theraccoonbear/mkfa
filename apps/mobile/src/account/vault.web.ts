import type { Entry, Vault } from './vault';

/**
 * A browser has no keystore (ADR-1028). The sign-in under way belongs to one tab, so that two tabs
 * do not spoil each other's.
 */
const storeOf = (entry: Entry) => (entry === 'session' ? localStorage : sessionStorage);
const keyOf = (entry: Entry) => `mkfa-${entry}`;

// Async, so that a browser that refuses its storage gives a rejection.
export const vault: Vault = {
  read: async (entry) => {
    try {
      return storeOf(entry).getItem(keyOf(entry)) ?? undefined;
    } catch {
      return undefined;
    }
  },
  write: async (entry, value) => storeOf(entry).setItem(keyOf(entry), value),
  remove: async (entry) => storeOf(entry).removeItem(keyOf(entry)),
};
