import type { LatLon } from '../latlon.ts';
import type { PlaceAddress } from './address.ts';
import {
  readSavedList,
  type SavedEntry,
  type SavedList,
  type SavedListFault,
  type SavedRowFault,
} from './list.ts';

/** A place as it will be stored in a list (ADR-1210). */
export interface PlaceDraft {
  readonly title?: string;
  readonly note?: string;
  readonly url?: string;
  readonly tags: readonly string[];
  readonly comment?: string;
  readonly name?: string;
  readonly cellId?: string;
  readonly cid?: string;
  /** Only the position of a dropped pin: the hint in an address is none. */
  readonly position?: LatLon;
}

/** What a file would add, for a look before it does. */
export interface ListDraft {
  readonly description?: string;
  /** Each once. Those that cannot be told to be places are among them. */
  readonly places: readonly PlaceDraft[];
  /** How many of them cannot be told to be places. */
  readonly unclear: number;
  /** Entries that are not places, such as web pages, and are left out. */
  readonly others: number;
  /** Entries that say the same place again. What they say beyond the first is added to it. */
  readonly repeated: number;
  readonly unread: readonly { readonly line: number; readonly fault: SavedRowFault }[];
  /** Whether the columns were guessed, as in an export in another language. */
  readonly guessed: boolean;
}

/**
 * What the file of one list would add. A file whose columns are not known by name has to have a
 * place in it: an export has CSV files of other products, with addresses in them too.
 */
export function draftSavedList(text: string): ListDraft | SavedListFault {
  const list = readSavedList(text);
  if (typeof list === 'string') return list;
  if (list.columns === 'guessed' && !list.entries.some(({ address }) => address.kind === 'place')) {
    return 'foreign';
  }
  return draft(list);
}

function draft({ description, entries, unread, columns }: SavedList): ListDraft {
  const places = new Map<string, PlaceDraft>();
  let [unclear, others, repeated] = [0, 0, 0];
  for (const entry of entries) {
    const { kind } = entry.address;
    if (kind === 'other') {
      others++;
      continue;
    }
    const place = placeOf(entry);
    const key = keyOf(place, entry.line);
    const before = places.get(key);
    if (before) repeated++;
    else if (kind === 'unknown') unclear++;
    places.set(key, before ? together(before, place) : place);
  }
  return {
    ...(description !== undefined && { description }),
    places: [...places.values()],
    ...{ unclear, others, repeated, unread },
    guessed: columns === 'guessed',
  };
}

function placeOf({ title, note, url, tags, comment, address }: SavedEntry): PlaceDraft {
  const known: PlaceAddress = address.kind === 'place' ? address : {};
  const { name, cellId, cid, position } = known;
  return {
    ...(title !== undefined && { title }),
    ...(note !== undefined && { note }),
    ...(url !== undefined && { url }),
    tags,
    ...(comment !== undefined && { comment }),
    ...(name !== undefined && { name }),
    ...(cellId !== undefined && { cellId }),
    ...(cid !== undefined && { cid }),
    ...(position && { position }),
  };
}

/** The store recognises a place by the same things in the same order. */
function keyOf({ cid, url, title }: PlaceDraft, line: number): string {
  if (cid !== undefined) return `cid ${cid}`;
  if (url !== undefined) return `url ${url}`;
  return title === undefined ? `line ${line}` : `title ${title}`;
}

function together(first: PlaceDraft, second: PlaceDraft): PlaceDraft {
  const note = joined(first.note, second.note);
  const comment = joined(first.comment, second.comment);
  return {
    ...second,
    ...first,
    ...(note !== undefined && { note }),
    ...(comment !== undefined && { comment }),
    tags: [...new Set([...first.tags, ...second.tags])],
  };
}

const joined = (first?: string, second?: string) =>
  first !== undefined && second !== undefined && first !== second
    ? `${first}\n${second}`
    : (first ?? second);
