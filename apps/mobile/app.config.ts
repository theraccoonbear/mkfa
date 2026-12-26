import type { ConfigContext, ExpoConfig } from 'expo/config';

const backend = process.env['EXPO_PUBLIC_MKFA_BACKEND'];
if (
  backend &&
  !/^(https:\/\/[a-z0-9.-]+|http:\/\/(localhost|127\.0\.0\.1))(:\d+)?$/.test(backend)
) {
  throw new Error('MKFA_BACKEND is not an https origin such as https://api.example.org');
}

/** app.json, plus the path the browser build is served under: it differs per pull request. */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  experiments: { ...config.experiments, baseUrl: process.env['MKFA_WEB_BASE'] ?? '' },
});
