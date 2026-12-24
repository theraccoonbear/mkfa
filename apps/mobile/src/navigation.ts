/** Every screen but the first has one parent, where "back" leads (ADR-1040). */
export type Screen =
  | { readonly name: 'record' }
  | { readonly name: 'recordings' }
  | { readonly name: 'recording'; readonly id: number };

export const HOME: Screen = { name: 'record' };

export interface Navigation {
  readonly screen: Screen;
  readonly open: (screen: Screen) => void;
  /** To the parent. */
  readonly back: () => void;
}

export function parentOf(screen: Screen): Screen | undefined {
  switch (screen.name) {
    case 'record':
      return undefined;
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
    case 'record':
      return '';
    case 'recordings':
      return 'recordings';
    case 'recording':
      return `recordings/${screen.id}`;
  }
}

/** The first screen for a path that means nothing. */
export function screenAt(path: string): Screen {
  if (path === 'recordings') return { name: 'recordings' };
  const id = /^recordings\/(\d{1,15})$/.exec(path)?.[1];
  return id === undefined ? HOME : { name: 'recording', id: Number(id) };
}
