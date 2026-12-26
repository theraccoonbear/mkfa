const KEY = 'mkfa.last-place';

/** What the browser keeps of the last place. It throws where storage is switched off. */
export const area = {
  read: () => localStorage.getItem(KEY),
  write: (text: string) => localStorage.setItem(KEY, text),
};
