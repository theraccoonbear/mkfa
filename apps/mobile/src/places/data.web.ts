const missing = () => Promise.reject(new Error('the browser build has no place data'));

export const readPlaceFiles: () => Promise<readonly Uint8Array[]> = missing;
export const readLicence: (file: string) => Promise<string> = missing;
