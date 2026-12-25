/**
 * A strict, non-validating XML 1.0 reader for files from strangers (ADR-1003).
 * It takes time linear in the input, on Hermes too: nothing here slices or
 * searches the rest of the input per element. A DOCTYPE is refused, so only the
 * five predefined entities exist.
 */

export class XmlError extends Error {
  override name = 'XmlError';
  /** Offset in the input at which the problem was found. */
  readonly at: number;

  constructor(message: string, at: number) {
    super(message);
    this.at = at;
  }
}

export interface XmlHandler {
  /** The namespace is undefined for an undeclared prefix, '' for no namespace. */
  open(
    localName: string,
    namespace: string | undefined,
    attributes: ReadonlyMap<string, string>,
    at: number,
  ): void;
  text(text: string): void;
  close(at: number): void;
}

const MAX_DEPTH = 100;
const MAX_ATTRIBUTES = 1000;
const MAX_NAME = 1000;
/** Of one tag, with all its attributes and spaces. It is read in one go. */
const MAX_TAG = 100_000;
const MAX_DECLARATION = 1000;
const MAX_REFERENCE = 32;

const INVALID_CHAR = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u;
const NAME =
  /^[:A-Z_a-z\u{C0}-\u{D6}\u{D8}-\u{F6}\u{F8}-\u{2FF}\u{370}-\u{37D}\u{37F}-\u{1FFF}\u{200C}-\u{200D}\u{2070}-\u{218F}\u{2C00}-\u{2FEF}\u{3001}-\u{D7FF}\u{F900}-\u{FDCF}\u{FDF0}-\u{FFFD}\u{10000}-\u{EFFFF}][-.0-9:A-Z_a-z\u{B7}\u{C0}-\u{D6}\u{D8}-\u{F6}\u{F8}-\u{37D}\u{37F}-\u{1FFF}\u{200C}-\u{200D}\u{203F}\u{2040}\u{2070}-\u{218F}\u{2C00}-\u{2FEF}\u{3001}-\u{D7FF}\u{F900}-\u{FDCF}\u{FDF0}-\u{FFFD}\u{10000}-\u{EFFFF}]*$/u;
const DECLARATION =
  /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"1\.[0-9]+"|'1\.[0-9]+')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"[A-Za-z][\w.-]*"|'[A-Za-z][\w.-]*'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*\?>$/;
const NAME_END = new Set(Array.from(' \t\r\n/>=<"\'?&', (char) => char.charCodeAt(0)));

const ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

interface Element {
  readonly name: string;
  readonly namespaces: ReadonlyMap<string, string> | undefined;
}

function isSpace(code: number): boolean {
  return code === 0x20 || code === 0x0a || code === 0x0d || code === 0x09;
}

/** Replaces the references in a run of text that starts at the given offset. */
function decode(raw: string, at: number): string {
  if (!raw.includes('&')) return raw;
  let decoded = '';
  let from = 0;
  for (let start = raw.indexOf('&'); start >= 0; start = raw.indexOf('&', from)) {
    const reference = raw.slice(start + 1, start + 1 + MAX_REFERENCE);
    const length = reference.indexOf(';');
    if (length < 0) throw new XmlError('"&" does not start a reference', at);
    decoded += raw.slice(from, start) + dereference(reference.slice(0, length), at);
    from = start + length + 2;
  }
  return decoded + raw.slice(from);
}

function dereference(reference: string, at: number): string {
  const entity = ENTITIES.get(reference);
  if (entity !== undefined) return entity;
  const digits = /^#(?:x([0-9A-Fa-f]+)|([0-9]+))$/.exec(reference);
  if (!digits) throw new XmlError(`unknown entity "&${reference};"`, at);
  const code = digits[1] ? parseInt(digits[1], 16) : parseInt(digits[2] as string, 10);
  const char = code <= 0x10ffff ? String.fromCodePoint(code) : '';
  if (!char || INVALID_CHAR.test(char)) {
    throw new XmlError(`"&${reference};" is not a character allowed in XML`, at);
  }
  return char;
}

export function readXml(input: string, handler: XmlHandler): void {
  for (const step of readXmlInSteps(input, handler)) void step;
}

/** Where a step through a text with references ends: not inside a reference. */
function stepEnd(text: string, from: number): number {
  const end = from + STEP_TEXT;
  if (end >= text.length) return text.length;
  const reference = text.lastIndexOf('&', end - 1);
  // A longer one is an error, which decode finds wherever the step ends.
  return reference >= end - MAX_REFERENCE && reference > from ? reference : end;
}

/** Characters checked, and tags read, between two steps. */
const STEP_LENGTH = 1 << 18;
const STEP_TAGS = 250;
/** Characters of a text with references that are replaced between two steps. */
const STEP_TEXT = 1 << 14;

/**
 * readXml for a caller that has something else to do in between: yields the
 * offset it has come to, first of a check of all characters, then of the reading.
 */
export function* readXmlInSteps(input: string, handler: XmlHandler): Generator<number, void> {
  for (let start = 0; start < input.length;) {
    let end = Math.min(start + STEP_LENGTH, input.length);
    // Not between the two halves of a character.
    if (end < input.length && (input.charCodeAt(end) & 0xfc00) === 0xdc00) end++;
    const invalid = input.slice(start, end).search(INVALID_CHAR);
    if (invalid >= 0) throw new XmlError('character not allowed in XML', start + invalid);
    start = end;
    yield 0;
  }

  const open: Element[] = [];
  let pos = input.charCodeAt(0) === 0xfeff ? 1 : 0;
  let rootSeen = false;

  function skipSpace(): boolean {
    const start = pos;
    while (isSpace(input.charCodeAt(pos))) {
      if (++pos - start > MAX_TAG)
        throw new XmlError(`a tag is longer than ${MAX_TAG} characters`, start);
    }
    return pos > start;
  }

  /** Moves past the next occurrence of the marker and returns what precedes it. */
  function until(marker: string, what: string): string {
    const end = input.indexOf(marker, pos);
    if (end < 0) throw new XmlError(`${what} is not closed`, pos);
    const content = input.slice(pos, end);
    pos = end + marker.length;
    return content;
  }

  function readName(what: string): string {
    const start = pos;
    while (pos < input.length && pos - start <= MAX_NAME && !NAME_END.has(input.charCodeAt(pos))) {
      pos++;
    }
    const name = pos - start <= MAX_NAME ? input.slice(start, pos) : '';
    if (!NAME.test(name)) throw new XmlError(`invalid ${what} name`, start);
    return name;
  }

  /** The text up to an offset, with its references as they are. */
  function readText(end: number): string {
    const start = pos;
    const raw = input.slice(start, end).replace(/\r\n?/g, '\n');
    pos = end;
    if (open.length === 0) {
      if (/[^ \t\n]/.test(raw)) throw new XmlError('text outside the root element', start);
      return '';
    }
    if (raw.includes(']]>')) throw new XmlError('"]]>" is not allowed in text', start);
    return raw;
  }

  function readAttributes(): Map<string, string> {
    const attributes = new Map<string, string>();
    const start = pos;
    for (;;) {
      const spaced = skipSpace();
      const at = pos;
      const next = input[pos];
      if (next === undefined) throw new XmlError('start tag is not closed', at);
      if (next === '>' || next === '/') return attributes;
      if (!spaced) throw new XmlError('space expected before an attribute', at);
      const name = readName('attribute');
      skipSpace();
      if (input[pos] !== '=') throw new XmlError(`attribute "${name}" has no value`, at);
      pos++;
      skipSpace();
      const quote = input[pos];
      if (quote !== '"' && quote !== "'") {
        throw new XmlError(`the value of attribute "${name}" is not quoted`, at);
      }
      pos++;
      const raw = until(quote, `attribute "${name}"`);
      if (pos - start > MAX_TAG) {
        throw new XmlError(`a tag is longer than ${MAX_TAG} characters`, at);
      }
      if (raw.includes('<')) throw new XmlError(`"<" in the value of attribute "${name}"`, at);
      if (attributes.has(name)) throw new XmlError(`attribute "${name}" is repeated`, at);
      if (attributes.size >= MAX_ATTRIBUTES) {
        throw new XmlError(`an element has more than ${MAX_ATTRIBUTES} attributes`, at);
      }
      attributes.set(name, decode(raw.replace(/\r\n|[\r\n\t]/g, ' '), at));
    }
  }

  function namespaceOf(prefix: string): string | undefined {
    for (let i = open.length - 1; i >= 0; i--) {
      const uri = open[i]?.namespaces?.get(prefix);
      if (uri !== undefined) return uri;
    }
    return prefix === '' ? '' : undefined;
  }

  function readStartTag(at: number): void {
    if (open.length === 0 && rootSeen) throw new XmlError('more than one root element', at);
    if (open.length >= MAX_DEPTH) {
      throw new XmlError(`elements are nested more than ${MAX_DEPTH} deep`, at);
    }
    rootSeen = true;
    const name = readName('element');
    const attributes = readAttributes();
    let namespaces: Map<string, string> | undefined;
    for (const [key, value] of attributes) {
      if (key === 'xmlns') (namespaces ??= new Map()).set('', value);
      else if (key.startsWith('xmlns:')) (namespaces ??= new Map()).set(key.slice(6), value);
    }
    open.push({ name, namespaces });
    const colon = name.indexOf(':');
    const prefix = colon < 0 ? '' : name.slice(0, colon);
    handler.open(name.slice(colon + 1), namespaceOf(prefix), attributes, at);
    if (input[pos] === '/') {
      pos++;
      if (input[pos] !== '>') throw new XmlError('"/" in a start tag', at);
      closeElement(at);
    }
    pos++;
  }

  function closeElement(at: number): void {
    open.pop();
    handler.close(at);
  }

  function readEndTag(at: number): void {
    const name = readName('element');
    skipSpace();
    if (input[pos] !== '>') throw new XmlError(`end tag "${name}" is not closed`, at);
    pos++;
    const expected = open.at(-1)?.name;
    if (expected === undefined) throw new XmlError(`unexpected end tag "${name}"`, at);
    if (name !== expected) {
      throw new XmlError(`end tag "${name}" where "${expected}" is expected`, at);
    }
    closeElement(at);
  }

  function readMarkup(): void {
    const at = pos;
    if (input.startsWith('</', pos)) {
      pos += 2;
      readEndTag(at);
    } else if (input.startsWith('<!--', pos)) {
      pos += 4;
      until('--', 'comment');
      if (input[pos] !== '>') throw new XmlError('"--" inside a comment', at);
      pos++;
    } else if (input.startsWith('<![CDATA[', pos)) {
      if (open.length === 0) throw new XmlError('text outside the root element', at);
      pos += 9;
      handler.text(until(']]>', 'CDATA section').replace(/\r\n?/g, '\n'));
    } else if (input.startsWith('<!DOCTYPE', pos)) {
      throw new XmlError('a DOCTYPE is not accepted', at);
    } else if (input.startsWith('<?', pos)) {
      pos += 2;
      const target = readName('processing instruction');
      if (target.toLowerCase() === 'xml') throw new XmlError('misplaced XML declaration', at);
      if (!isSpace(input.charCodeAt(pos)) && !input.startsWith('?>', pos)) {
        throw new XmlError('invalid processing instruction', at);
      }
      until('?>', 'processing instruction');
    } else {
      pos++;
      readStartTag(at);
    }
  }

  if (input.startsWith('<?xml', pos) && isSpace(input.charCodeAt(pos + 5))) {
    const start = pos;
    until('?>', 'XML declaration');
    if (pos - start > MAX_DECLARATION || !DECLARATION.test(input.slice(start, pos))) {
      throw new XmlError('invalid XML declaration', start);
    }
  }
  for (let tags = 1; pos < input.length; tags++) {
    if (tags % STEP_TAGS === 0) yield pos;
    const next = input.indexOf('<', pos);
    const start = pos;
    const text = readText(next < 0 ? input.length : next);
    if (!text.includes('&')) {
      if (text) handler.text(text);
    } else {
      for (let from = 0; from < text.length;) {
        const end = stepEnd(text, from);
        handler.text(decode(text.slice(from, end), start));
        from = end;
        if (from < text.length) yield pos;
      }
    }
    if (next >= 0) readMarkup();
  }
  const unclosed = open.at(-1);
  if (unclosed) throw new XmlError(`element "${unclosed.name}" is not closed`, pos);
  if (!rootSeen) throw new XmlError('no root element', pos);
}
