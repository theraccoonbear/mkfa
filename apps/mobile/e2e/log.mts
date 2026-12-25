/**
 * Whether a line of the log has a position of the walks, which all are at
 * Devil's Lake. Not after a digit: Chromium writes 05:28:43.426275 as
 * 052843.426275.
 */
export const hasPosition = (line: string) => /(?<!\d)(43\.4\d{4}|89\.7\d{4})/.test(line);
