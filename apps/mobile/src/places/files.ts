import { getDocumentAsync } from 'expo-document-picker';

/** The addresses of the files that were chosen, an archive in several parts for instance. */
export async function pickExports(): Promise<readonly string[]> {
  // Every file can be chosen: not every app knows the type of CSV.
  const { assets } = await getDocumentAsync({ multiple: true, copyToCacheDirectory: false });
  return (assets ?? []).map(({ uri }) => uri);
}
