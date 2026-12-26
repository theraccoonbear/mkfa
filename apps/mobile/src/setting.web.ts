// The browser refuses its storage in some private modes: see setting.ts.

const keyOf = (name: string) => `mkfa-setting-${name}`;

export function readSetting(name: string): string | undefined {
  try {
    return localStorage.getItem(keyOf(name)) ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeSetting(name: string, value: string): void {
  try {
    localStorage.setItem(keyOf(name), value);
  } catch {
    // it holds until the page is left
  }
}
