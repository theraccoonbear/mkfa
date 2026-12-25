import { getDocumentAsync } from 'expo-document-picker';
import {
  exportName,
  MAX_FILE_BYTES,
  MIME_TYPES,
  type FileExport,
  type Format,
  type GpxFile,
} from './limits';

// For the browser: a download instead of the share sheet. Nothing is sent anywhere.

export const SHARE_LABELS: Record<Format, string> = {
  gpx: 'Download as GPX',
  json: 'Download raw data',
};
export const SHARE_NOW_LABEL = 'Download file';
export const system = () => navigator.userAgent;
export const VERSIONS = 'the versions of the app, the browser and the system';

export const removeOldExports = () => undefined;

export function createExport(startedAt: number, format: Format): FileExport {
  const parts: string[] = [];
  return {
    append: async (text) => {
      parts.push(text);
    },
    share: async () => {
      const url = URL.createObjectURL(new Blob(parts, { type: MIME_TYPES[format] }));
      const link = document.createElement('a');
      link.href = url;
      link.download = exportName(startedAt, format);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    discard: () => undefined,
  };
}

export async function pickFile(): Promise<GpxFile | undefined> {
  const { assets } = await getDocumentAsync({ type: '*/*', base64: false });
  const [asset] = assets ?? [];
  if (!asset?.file) return undefined;
  const { file, uri } = asset;
  URL.revokeObjectURL(uri);
  return { read: async () => (file.size > MAX_FILE_BYTES ? null : file.text()) };
}
