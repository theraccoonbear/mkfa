const setting = process.env.EXPO_PUBLIC_MKFA_BACKEND || undefined;

/**
 * As in backend.ts. Also undefined on GitHub Pages, where the previews of pull requests share the
 * origin and could read a session (ADR-1010).
 */
export const BACKEND: string | undefined = window.location.hostname.endsWith('.github.io')
  ? undefined
  : setting;
