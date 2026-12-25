import { getDocumentAsync } from 'expo-document-picker';
import { exportName, MAX_FILE_BYTES, type GpxExport, type GpxFile } from './limits';

// For the browser: a download instead of the share sheet. Nothing is sent anywhere.

export const SHARE_LABEL = 'Download as GPX';
export const SHARE_NOW_LABEL = 'Download file';

export const removeOldExports = () => undefined;

export function createExport(startedAt: number): GpxExport {
  const parts: string[] = [];
  return {
    append: async (text) => {
      parts.push(text);
    },
    share: async () => {
      const url = URL.createObjectURL(new Blob(parts, { type: 'application/gpx+xml' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = exportName(startedAt);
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
