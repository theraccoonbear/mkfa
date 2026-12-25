import { Platform } from 'react-native';

/** Every screen but the first has one parent, where "back" leads (ADR-1040). */
export type Screen =
  /** Only in the browser, where it is the first screen (ADR-1058). */
  | { readonly name: 'map' }
  | { readonly name: 'record' }
  | { readonly name: 'recordings' }
  | { readonly name: 'recording'; readonly id: number };

export const HOME: Screen = Platform.OS === 'web' ? { name: 'map' } : { name: 'record' };

export interface Navigation {
  readonly screen: Screen;
  readonly open: (screen: Screen) => void;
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
      return { name: 'recordings' };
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
  }
}

/** The first screen for a path that means nothing. */
export function screenAt(path: string): Screen {
  if (path === 'record') return { name: 'record' };
  if (path === 'recordings') return { name: 'recordings' };
  const id = /^recordings\/(\d{1,15})$/.exec(path)?.[1];
  return id === undefined ? HOME : { name: 'recording', id: Number(id) };
}
