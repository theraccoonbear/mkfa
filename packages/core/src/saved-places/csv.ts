/**
 * Reads CSV as RFC 4180 describes it, for files from strangers (ADR-1207). Line
 * breaks may be CRLF, LF or CR. Beyond the RFC, a quote inside a field that does
 * not begin with one is a character like any other.
 */

export interface CsvRow {
  /** Line on which the row begins, from 1. */
  readonly line: number;
  /** Undefined for a row that cannot be read. An empty line has one empty field. */
  readonly fields: readonly string[] | undefined;
}

export interface CsvStep {
  readonly row: CsvRow;
  /** Offset of the next row, or the length of the text. */
  readonly next: number;
  readonly nextLine: number;
}

/** The offset behind the line break at or after an offset, or the length of the text. */
export function nextLineAt(text: string, from: number): number {
  for (let at = from; at < text.length; at++) {
    const char = text[at];
    if (char === '\n') return at + 1;
    if (char === '\r') return text[at + 1] === '\n' ? at + 2 : at + 1;
  }
  return text.length;
}

/**
 * The row at an offset where a line begins. After one that cannot be read, the
 * next row is the next line: a missing quote must not take the rest of the file.
 */
export function readRow(text: string, start: number, line: number): CsvStep {
  const fields: string[] = [];
  let at = start;
  let breaks = 0;
  for (;;) {
    if (text[at] === '"') {
      let field = '';
      let from = at + 1;
      for (;;) {
        const quote = text.indexOf('"', from);
        if (quote < 0) return unreadable(text, start, line);
        field += text.slice(from, quote);
        at = quote + 1;
        if (text[at] !== '"') break;
        field += '"';
        from = at + 1;
      }
      breaks += field.match(/\r\n|[\r\n]/g)?.length ?? 0;
      fields.push(field);
    } else {
      const from = at;
      while (at < text.length && text[at] !== ',' && text[at] !== '\n' && text[at] !== '\r') at++;
      fields.push(text.slice(from, at));
    }
    if (text[at] === ',') {
      at++;
    } else if (at === text.length || text[at] === '\n' || text[at] === '\r') {
      const next = nextLineAt(text, at);
      return { row: { line, fields }, next, nextLine: line + breaks + 1 };
    } else {
      return unreadable(text, start, line);
    }
  }
}

function unreadable(text: string, start: number, line: number): CsvStep {
  return { row: { line, fields: undefined }, next: nextLineAt(text, start), nextLine: line + 1 };
}
