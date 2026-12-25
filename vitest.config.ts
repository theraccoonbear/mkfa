import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{packages/*,server}/test/**/*.test.ts', 'apps/mobile/e2e/*.test.mts'],
    // only against hangs: the defaults are too short on a busy machine
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
