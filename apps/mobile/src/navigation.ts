import { Platform } from 'react-native';
import { BACKEND } from './account/backend';

/** Every screen but the first has one parent, where "back" leads (ADR-1040). */
export type Screen =
  /** The first screen in the browser and on Android (ADR-1058, ADR-1094). */
  | { readonly name: 'map' }
  | { readonly name: 'record' }
  | { readonly name: 'recordings' }
  | { readonly name: 'recording'; readonly id: number }
  /** The made-up recordings, apart from the real ones. */
  | { readonly name: 'examples' }
  | { readonly name: 'example'; readonly id: number }
  /** A GPX file that has been opened, before it is added. */
  | { readonly name: 'import' }
  /** Only in a build with a backend (ADR-1028). */
  | { readonly name: 'account' };

export const HOME: Screen = Platform.OS === 'ios' ? { name: 'record' } : { name: 'map' };

export interface Navigation {
  readonly screen: Screen;
  readonly open: (screen: Screen) => void;
  /** Opens it in the place of the current screen, which "back" then does not lead to. */
  readonly replace: (screen: Screen) => void;
  /** To the parent. */
  readonly back: () => void;
}

export function parentOf(screen: Screen): Screen | undefined {
  switch (screen.name) {
    case 'map':
      return undefined;
    case 'record':
      return HOME.name === 'record' ? undefined : HOME;
    case 'recordings':
      return HOME;
    case 'recording':
    case 'examples':
    case 'import':
    case 'account':
      return { name: 'recordings' };
    case 'example':
      return { name: 'examples' };
  }
}

/** The screen after those it lies on. */
export function lineage(screen: Screen): Screen[] {
  const parent = parentOf(screen);
  return parent ? [...lineage(parent), screen] : [screen];
}

export function pathOf(screen: Screen): string {
  switch (screen.name) {
    case 'map':
      return '';
    case 'record':
      return HOME.name === 'record' ? '' : 'record';
    case 'recordings':
      return 'recordings';
    case 'recording':
      return `recordings/${screen.id}`;
    case 'examples':
      return 'examples';
    case 'example':
      return `examples/${screen.id}`;
    case 'import':
      return 'recordings/import';
    case 'account':
      return 'account';
  }
}

/** The first screen for a path that means nothing. */
export function screenAt(path: string): Screen {
  if (path === 'record') return { name: 'record' };
  if (path === 'recordings') return { name: 'recordings' };
  if (path === 'recordings/import') return { name: 'import' };
  if (path === 'examples') return { name: 'examples' };
  if (path === 'account' && BACKEND !== undefined) return { name: 'account' };
  const [, list, id] = /^(recordings|examples)\/(\d{1,15})$/.exec(path) ?? [];
  if (id === undefined) return HOME;
  return { name: list === 'examples' ? 'example' : 'recording', id: Number(id) };
}
