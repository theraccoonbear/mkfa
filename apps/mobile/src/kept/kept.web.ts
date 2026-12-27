import type { Kept } from './types';

const none: [] = [];

/** The browser build keeps no maps (ADR-1114). */
export const kept: Kept = {
  available: false,
  start: () => undefined,
  maps: () => none,
  subscribe: () => () => undefined,
  keep: async () => 'failed',
  remove: async () => undefined,
  stopped: () => false,
};
