import { draftSavedList, type ListDraft } from '@mkfa/core/saved-places';
import { nextTask } from '../turns';
import type { NewList, SavedPlaces, StoredList } from './store';

/** A list in the chosen files, before it is stored. */
export interface FoundList {
  readonly name: string;
  readonly exportedAt: number | undefined;
  readonly draft: ListDraft;
  /** The stored list of the same name. */
  readonly there: StoredList | undefined;
}

export interface Preview {
  readonly lists: readonly FoundList[];
  /** CSV files that are not lists of saved places. */
  readonly skipped: number;
  /** Why files are not read, without their names. */
  readonly problems: readonly string[];
}

const PROBLEMS = {
  damaged: 'The archive is damaged or incomplete. Download it again.',
  large: 'The file is too large. When you make the export, choose only “Saved”.',
  unreadable: 'The file cannot be read.',
  noLists: 'There is no list of saved places in the file.',
} as const;

/** Reads the files one after the other. Undefined once `stopped` says so. */
export async function preview(
  store: SavedPlaces,
  uris: readonly string[],
  stopped: () => boolean,
): Promise<Preview | undefined> {
  const { lists: stored } = await store.lists();
  const lists: FoundList[] = [];
  const names = new Set<string>();
  const problems = new Set<string>();
  let skipped = 0;
  for (const uri of uris) {
    // The error is dropped: it can name the file.
    const read = await store.readExport(uri).catch(() => ({ fault: 'unreadable' as const }));
    if (stopped()) return undefined;
    if ('fault' in read) {
      problems.add(PROBLEMS[read.fault]);
      continue;
    }
    const before = lists.length;
    for (const { name, text, time } of read.files) {
      await nextTask();
      if (stopped()) return undefined;
      const draft = draftSavedList(text);
      if (typeof draft === 'string') {
        skipped++;
        continue;
      }
      const free = freeName(name ?? 'List without a name', names);
      names.add(free);
      lists.push({
        name: free,
        exportedAt: time ?? undefined,
        draft,
        there: stored.find((list) => list.name === free),
      });
    }
    if (lists.length === before) problems.add(PROBLEMS.noLists);
  }
  return { lists, skipped, problems: [...problems] };
}

/** Two files can have the same name, in two folders or two archives. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  let free = name;
  for (let i = 2; taken.has(free); i++) free = `${name} (${i})`;
  return free;
}

export const toStore = ({ name, exportedAt, draft, there }: FoundList): NewList => ({
  name,
  description: draft.description,
  exportedAt,
  replaces: there?.id,
  places: draft.places,
});

const LINES = 5;
const REASONS = {
  quotes: 'a quotation mark is wrong',
  fields: 'it has too many fields',
} as const;

/** What is to be said about a list before it is stored, a sentence each. */
export function notesOf({ draft, there }: FoundList): string[] {
  const { unclear, others, repeated, unread, guessed } = draft;
  const of = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
  const rows = unread
    .slice(0, LINES)
    .map(({ line, fault }) => `line ${line}, ${REASONS[fault]}`)
    .join('; ');
  return [
    there &&
      `Already stored, with ${of(there.places, 'place', 'places')}. Choose it to replace it.`,
    unclear > 0 && `${of(unclear, 'entry', 'entries')} may not be a place, and will be marked.`,
    others > 0 &&
      `Left out: ${of(others, 'entry that is', 'entries that are')} not a place, such as a web page.`,
    repeated > 0 && `${of(repeated, 'entry repeats', 'entries repeat')} a place of the list.`,
    unread.length > 0 &&
      `${of(unread.length, 'row', 'rows')} cannot be read: ${rows}${unread.length > LINES ? ' and more' : ''}.`,
    guessed &&
      `The names of the columns are not known, so they were guessed. The first place is “${draft.places[0]?.title ?? ''}”.`,
  ].filter((note) => typeof note === 'string');
}
