/** Every screen but the first has one parent, where "back" leads (ADR-1040). */
export type Screen =
  | { readonly name: 'record' }
  | { readonly name: 'recordings' }
  | { readonly name: 'recording'; readonly id: number }
  /** The made-up recordings, apart from the real ones. */
  | { readonly name: 'examples' }
  | { readonly name: 'example'; readonly id: number };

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
    case 'examples':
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
    case 'record':
      return '';
    case 'recordings':
      return 'recordings';
    case 'recording':
      return `recordings/${screen.id}`;
    case 'examples':
      return 'examples';
    case 'example':
      return `examples/${screen.id}`;
  }
}

/** The first screen for a path that means nothing. */
export function screenAt(path: string): Screen {
  if (path === 'recordings') return { name: 'recordings' };
  if (path === 'examples') return { name: 'examples' };
  const [, list, id] = /^(recordings|examples)\/(\d{1,15})$/.exec(path) ?? [];
  if (id === undefined) return HOME;
  return { name: list === 'examples' ? 'example' : 'recording', id: Number(id) };
}
