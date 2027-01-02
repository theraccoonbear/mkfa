import { File, Paths } from 'expo-file-system';

/** The files in which saved places are looked up (ADR-1208). The gradle file of the recorder puts them into the app. */
const NAMES = ['businesses', 'outdoors'];
const assetAt = (name: string) => new File(Paths.bundle, name);

export const readPlaceFiles = (): Promise<readonly Uint8Array[]> =>
  Promise.all(NAMES.map((name) => assetAt(`${name}.places`).bytes()));

/** What the files ask to come with them. */
export const readLicence = (file: string): Promise<string> => assetAt(file).text();
