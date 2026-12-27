import { Platform } from 'react-native';

/**
 * Origin of the backend, a setting of the build (ADR-1028). Undefined in a build without it, and
 * on iOS, where nothing has been tried yet: the app then shows nothing about signing in.
 */
export const BACKEND: string | undefined =
  Platform.OS === 'ios' ? undefined : process.env.EXPO_PUBLIC_MKFA_BACKEND || undefined;
