import { File, Paths } from 'expo-file-system';

// One small file per setting. A setting that cannot be read is as good as none,
// and one that cannot be written holds until the app ends.

const fileOf = (name: string) => new File(Paths.document, `setting-${name}`);

export function readSetting(name: string): string | undefined {
  try {
    const file = fileOf(name);
    return file.exists ? file.textSync() : undefined;
  } catch {
    return undefined;
  }
}

export function writeSetting(name: string, value: string): void {
  try {
    fileOf(name).writeSync(value);
  } catch {
    // see above
  }
}
