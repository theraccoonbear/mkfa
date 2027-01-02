import type { SavedPlaces, StoredList, StoredPlace } from './store';

/** What one list says about a place. */
export interface Entry extends Pick<StoredPlace, 'note' | 'tags' | 'comment'> {
  readonly list: string;
}

/** A place once, with all lists that it is in. */
export interface ListedPlace extends Omit<StoredPlace, 'note' | 'tags' | 'comment'> {
  readonly lists: readonly number[];
  readonly entries: readonly Entry[];
}

/** All lists, and their places in the order of their names. */
export async function readAll(store: SavedPlaces): Promise<{
  readonly lists: readonly StoredList[];
  readonly places: readonly ListedPlace[];
}> {
  const { lists } = await store.lists();
  const places = new Map<number, ListedPlace>();
  for (const list of lists) {
    for (const { note, tags, comment, ...place } of await store.places(list.id)) {
      const before = places.get(place.id);
      places.set(place.id, {
        ...place,
        title: before?.title ?? place.title,
        url: before?.url ?? place.url,
        text: before?.text ?? place.text,
        lists: [...(before?.lists ?? []), list.id],
        entries: [...(before?.entries ?? []), { list: list.name, note, tags, comment }],
      });
    }
  }
  const named = [...places.values()].map((place) => ({ place, key: place.title?.toLowerCase() }));
  // Compared as plain text: that of the language is slow on Android with hundreds of names.
  named.sort((a, b) => (a.key === b.key ? 0 : (a.key ?? '\uffff') < (b.key ?? '\uffff') ? -1 : 1));
  return { lists, places: named.map(({ place }) => place) };
}
