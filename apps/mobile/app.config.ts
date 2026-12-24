import type { ConfigContext, ExpoConfig } from 'expo/config';

/** app.json, plus the path the browser build is served under: it differs per pull request. */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  experiments: { ...config.experiments, baseUrl: process.env['MKFA_WEB_BASE'] ?? '' },
});
