import { File, Paths } from 'expo-file-system';

// In the cache, which Android leaves out of its backups.
const file = () => new File(Paths.cache, 'last-place');

/** What the phone keeps of the last place. It throws where nothing can be read or written. */
export const area = {
  read: () => (file().exists ? file().textSync() : null),
  write: (text: string) => file().writeSync(text),
};
