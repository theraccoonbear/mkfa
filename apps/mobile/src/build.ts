import app from '../app.json';

/** Which build this is. There is no version scheme yet, so the commit tells builds apart. */
export const build = {
  version: app.expo.version,
  // Set by the Makefile. Written with a dot, or the bundler does not fill it in.
  commit: process.env.EXPO_PUBLIC_MKFA_COMMIT || null,
};
