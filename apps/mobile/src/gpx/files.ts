import { uuid } from 'expo';
import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { Platform } from 'react-native';
import { readForeignText } from '../../modules/recorder';
import {
  exportName,
  MAX_FILE_BYTES,
  MIME_TYPES,
  type FileExport,
  type Format,
  type GpxFile,
} from './limits';

export const SHARE_LABELS: Record<Format, string> = {
  gpx: 'Share as GPX',
  json: 'Share raw data',
};
export const SHARE_NOW_LABEL = 'Share file';
/** What the app runs on, as a file of raw data names it, and what the panel calls that. */
export const system = () => `${Platform.OS} ${Platform.Version}`;
export const VERSIONS = 'the versions of the app and the system';

/** The app that receives a file may read it only after the share sheet has closed. */
const KEEP_SHARED_MS = 10 * 60_000;

/** In the private cache, which other apps reach only through the grant for one file. */
const exportsDirectory = () => new Directory(Paths.cache, 'gpx-export');

function removeQuietly(entry: File | Directory): void {
  try {
    if (entry.exists) entry.delete();
  } catch {
    // The next start of the app tries again, and nothing about a file belongs in a log.
  }
}

/** Files that were shared before the app was closed. */
export const removeOldExports = () => removeQuietly(exportsDirectory());

export function createExport(startedAt: number, format: Format): FileExport {
  // The grant is for a path: an app that was given a file cannot reach the next one with it.
  const directory = new Directory(exportsDirectory(), uuid.v4());
  directory.create({ intermediates: true });
  const file = new File(directory, exportName(startedAt, format));
  let shared = false;
  return {
    append: async (text) => {
      await file.write(text, { append: true });
    },
    share: async () => {
      shared = true;
      try {
        await shareAsync(
          file.uri,
          Platform.OS === 'ios'
            ? { UTI: format === 'gpx' ? 'com.topografix.gpx' : 'public.json' }
            : { mimeType: MIME_TYPES[format], dialogTitle: SHARE_LABELS[format] },
        );
      } finally {
        setTimeout(() => removeQuietly(directory), KEEP_SHARED_MS);
      }
    },
    discard: () => {
      if (!shared) removeQuietly(directory);
    },
  };
}

export function fileAt(uri: string): GpxFile {
  return {
    uri,
    read: async () => {
      if (Platform.OS === 'android') {
        if (!readForeignText) throw new Error('no reader');
        return readForeignText(uri, MAX_FILE_BYTES);
      }
      // iOS hands over a copy that belongs to the app.
      const file = new File(uri);
      try {
        return file.size > MAX_FILE_BYTES ? null : await file.text();
      } finally {
        removeQuietly(file);
      }
    },
  };
}

/** Undefined when nothing was chosen. Every file can be: many apps do not know the type of GPX. */
export async function pickFile(): Promise<GpxFile | undefined> {
  const { assets } = await getDocumentAsync({ copyToCacheDirectory: Platform.OS === 'ios' });
  const [asset] = assets ?? [];
  return asset && fileAt(asset.uri);
}
