import { isWebAddress, readSavedAddress, type SavedAddress } from './address.ts';
import { nextLineAt, readRow, type CsvRow } from './csv.ts';

/** One entry of a list, as its owner saved it. Empty fields are left out. */
export interface SavedEntry {
  /** Line on which it begins in the file, from 1. */
  readonly line: number;
  readonly title?: string;
  readonly note?: string;
  /** As in the file, to open it in Google Maps. */
  readonly url?: string;
  readonly tags: readonly string[];
  readonly comment?: string;
  /** What `url` leads to. Only a `place` is one; `unknown` is to be shown as such. */
  readonly address: SavedAddress;
}

/**
 * Why a row is not an entry. `quotes`: a quoted field is not closed, or something
 * follows its closing quote; `fields`: it has more fields than there are columns,
 * so what belongs where is not known.
 */
export type SavedRowFault = 'quotes' | 'fields';

export interface SavedList {
  readonly description?: string;
  readonly entries: readonly SavedEntry[];
  /** Rows that are not in `entries`. Rows with nothing in them are in neither. */
  readonly unread: readonly { readonly line: number; readonly fault: SavedRowFault }[];
  /**
   * `named`: the columns have the names that are known. `guessed`: title and
   * address were found by their place and content, as in an export in another
   * language, so a preview should show what was taken for what.
   */
  readonly columns: 'named' | 'guessed';
  /** Columns whose meaning is not known. What they hold is in no entry. */
  readonly unknownColumns: number;
}

/**
 * Why a file is not read. `empty`: there is nothing in it; `foreign`: it is not a
 * list of saved items; `large`: over a limit.
 */
export type SavedListFault = 'empty' | 'foreign' | 'large';

/** Longest file read, in UTF-16 code units. */
export const MAX_SAVED_LIST_LENGTH = 16 * 1024 * 1024;
/** Most rows read from one file. */
export const MAX_SAVED_LIST_ROWS = 50_000;

type Column = 'title' | 'note' | 'url' | 'tags' | 'comment';

/** Google's documentation calls the address item_content_url; exports say URL. */
const NAMES: ReadonlyMap<string, Column> = new Map([
  ['title', 'title'],
  ['note', 'note'],
  ['url', 'url'],
  ['item_content_url', 'url'],
  ['tags', 'tags'],
  ['comment', 'comment'],
]);
/** The columns of an export by their number, whatever their names. */
const LAYOUTS: ReadonlyMap<number, readonly Column[]> = new Map([
  [3, ['title', 'note', 'url']],
  [4, ['title', 'note', 'url', 'comment']],
  [5, ['title', 'note', 'url', 'tags', 'comment']],
]);

/**
 * Reads the file of one list from a Google Takeout export. The text must already
 * be decoded from UTF-8. Never throws, and says nothing of what the file contains
 * when it cannot be read.
 */
export function readSavedList(text: string): SavedList | SavedListFault {
  if (text.length > MAX_SAVED_LIST_LENGTH) return 'large';
  // Not in a text file, but in an archive, or in text decoded wrongly.
  if (text.includes('\0')) return 'foreign';
  const { description, start, line } = skipDescription(text, text.startsWith('\u{FEFF}') ? 1 : 0);

  const rows: CsvRow[] = [];
  for (let at = start, nextLine = line; at < text.length;) {
    const step = readRow(text, at, nextLine);
    if (!step.row.fields || !isBlank(step.row.fields)) rows.push(step.row);
    if (rows.length > MAX_SAVED_LIST_ROWS + 1) return 'large';
    at = step.next;
    nextLine = step.nextLine;
  }
  if (rows.length === 0) return 'empty';

  const first = rows[0]?.fields;
  const header = first && !first.some(isWebAddress) ? first : undefined;
  const entryRows = header ? rows.slice(1) : rows;
  if (entryRows.length > MAX_SAVED_LIST_ROWS) return 'large';
  const columns = findColumns(header, entryRows);
  if (!columns) return 'foreign';

  const entries: SavedEntry[] = [];
  const unread: { line: number; fault: SavedRowFault }[] = [];
  for (const row of entryRows) {
    if (!row.fields) unread.push({ line: row.line, fault: 'quotes' });
    else if (!isBlank(row.fields.slice(columns.count))) {
      unread.push({ line: row.line, fault: 'fields' });
    } else entries.push(entryOf(row.line, row.fields, columns.at));
  }
  return {
    ...(description !== undefined && { description }),
    entries,
    unread,
    columns: columns.named ? 'named' : 'guessed',
    unknownColumns: columns.count - columns.at.size,
  };
}

/**
 * The description comes first, with an empty line after it. It is not known to be
 * valid CSV, so it is taken as it stands unless it is one quoted field. A header
 * in another language can have an empty line after it as well: it has several
 * fields, and is followed by addresses, where a description is followed by a header.
 */
function skipDescription(
  text: string,
  from: number,
): { readonly description?: string; readonly start: number; readonly line: number } {
  const { at: start, line } = skipEmptyLines(text, from, 1);
  const whole = { start, line };
  const { row, next, nextLine } = readRow(text, start, line);
  if (row.fields && isNamed(row.fields)) return whole;

  const quoted = text[start] === '"' && row.fields?.length === 1 && isLineBreak(text[next]);
  let end = quoted ? next : nextLineAt(text, start);
  let endLine = quoted ? nextLine : line + 1;
  const oneLine = isLineBreak(text[end]);
  while (end < text.length && !isLineBreak(text[end])) {
    end = nextLineAt(text, end);
    endLine++;
  }
  if (end === text.length) return whole;

  const after = skipEmptyLines(text, end, endLine);
  const following = readRow(text, after.at, after.line).row.fields;
  if (!following || after.at === text.length) return whole;
  const single = row.fields?.length === 1;
  if (!isNamed(following) && !(oneLine && (single || !following.some(isWebAddress)))) return whole;
  const description = (quoted ? row.fields?.[0] : undefined) ?? text.slice(start, end).trimEnd();
  return { description, start: after.at, line: after.line };
}

function skipEmptyLines(text: string, from: number, firstLine: number) {
  let at = from;
  let line = firstLine;
  while (isLineBreak(text[at])) {
    at = nextLineAt(text, at);
    line++;
  }
  return { at, line };
}

interface Columns {
  readonly at: ReadonlyMap<Column, number>;
  /** How many columns there are, known or not. */
  readonly count: number;
  readonly named: boolean;
}

/** Undefined when nothing in the file is known or looks like an address. */
function findColumns(
  header: readonly string[] | undefined,
  rows: readonly CsvRow[],
): Columns | undefined {
  const at = new Map<Column, number>();
  header?.forEach((name, index) => {
    const column = columnOf(name);
    if (column && !at.has(column)) at.set(column, index);
  });
  const count = header?.length ?? longest(rows);
  if (at.has('title') && at.has('url')) return { at, count, named: true };

  const url = at.get('url') ?? mostAddresses(rows, count);
  if (url === undefined) return undefined;
  at.set('url', url);
  const taken = new Set(at.values());
  const put = (column: Column, index: number) => {
    if (at.has(column) || taken.has(index)) return;
    at.set(column, index);
    taken.add(index);
  };
  const layout = LAYOUTS.get(count);
  if (layout?.indexOf('url') === url) layout.forEach(put);
  else if (count > 1) put('title', url === 0 ? 1 : 0);
  return { at, count, named: false };
}

function longest(rows: readonly CsvRow[]): number {
  return rows.reduce((length, { fields }) => Math.max(length, fields?.length ?? 0), 0);
}

/** The column with the most addresses, the first of several. */
function mostAddresses(rows: readonly CsvRow[], count: number): number | undefined {
  const addresses = new Map<number, number>();
  for (const { fields } of rows) {
    fields?.slice(0, count).forEach((field, index) => {
      if (isWebAddress(field)) addresses.set(index, (addresses.get(index) ?? 0) + 1);
    });
  }
  let best: number | undefined;
  for (const [index, found] of [...addresses].sort(([a], [b]) => a - b)) {
    if (best === undefined || found > (addresses.get(best) ?? 0)) best = index;
  }
  return best;
}

function entryOf(
  line: number,
  fields: readonly string[],
  at: ReadonlyMap<Column, number>,
): SavedEntry {
  const field = (column: Column) => fields[at.get(column) ?? -1]?.trim() ?? '';
  const [title, note, url, comment] = [
    field('title'),
    field('note'),
    field('url'),
    field('comment'),
  ];
  return {
    line,
    ...(title && { title }),
    ...(note && { note }),
    ...(url && { url }),
    tags: field('tags')
      .split(';')
      .map((tag) => tag.trim())
      .filter((tag) => tag !== ''),
    ...(comment && { comment }),
    address: readSavedAddress(url),
  };
}

function columnOf(name: string): Column | undefined {
  return NAMES.get(name.trim().toLowerCase());
}

function isNamed(fields: readonly string[]): boolean {
  const columns = fields.map(columnOf);
  return columns.includes('title') && columns.includes('url');
}

function isBlank(fields: readonly string[]): boolean {
  return fields.every((field) => field.trim() === '');
}

function isLineBreak(char: string | undefined): boolean {
  return char === '\n' || char === '\r';
}
