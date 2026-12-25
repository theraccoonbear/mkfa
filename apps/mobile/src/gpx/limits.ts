/** Largest file that is read, in bytes: 100,000 points with 300 bytes each fit. */
export const MAX_FILE_BYTES = 32 * 1024 * 1024;

/** A file somebody has chosen. Its name and path are not kept, and it can be read once. */
export interface GpxFile {
  /** The text, or null when the file is larger than MAX_FILE_BYTES. */
  readonly read: () => Promise<string | null>;
}

/** A file that is being written, piece by piece. */
export interface GpxExport {
  readonly append: (text: string) => Promise<void>;
  /** Hands the finished file to the system. */
  readonly share: () => Promise<void>;
  /** Removes the file, unless it has been shared. */
  readonly discard: () => void;
}

/** By the local time of its start: the name must not tell a place. */
export function exportName(startedAt: number): string {
  const date = new Date(startedAt);
  const two = (n: number) => String(n).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `mkfa-${day}-${two(date.getHours())}${two(date.getMinutes())}.gpx`;
}
