import { readSetting, writeSetting } from '../setting';

export const damagedText =
  'Earlier recordings could not be opened, because the file that holds them is damaged. The file ' +
  'was not deleted: it is kept on this device. New recordings are saved in a new file. A recording ' +
  'that was running has been continued there as a new one.';

const SEEN = 'damaged-files-seen';

/** A setting may not be kept when the storage is full, and the notice should still go. */
let seen = 0;

/** Whether there is a damaged file that the user has not been told of. */
export const isNews = (files = 0) => files > Math.max(seen, Number(readSetting(SEEN) ?? 0));

export function markSeen(files = 0): void {
  seen = files;
  writeSetting(SEEN, String(files));
}
