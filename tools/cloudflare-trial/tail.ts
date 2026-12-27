// The live log of a Worker as `wrangler tail --format json` prints it.
/* eslint-disable @typescript-eslint/no-non-null-assertion -- indices are within bounds */

export interface Invocation {
  readonly id: string;
  /** The object that counts the requests is told apart from the ones that work. */
  readonly part: 'worker' | 'object' | 'limit';
  readonly cpuTime: number;
  readonly wallTime: number;
  readonly outcome: string;
  /** How often the isolate had done the same work before, when the code got as far as saying so. */
  readonly same: number | undefined;
}

/** Cuts a stream into its JSON objects, however they are indented. */
export function objects(): (chunk: string) => unknown[] {
  let rest = '';
  let at = 0;
  let depth = 0;
  let inString = false;
  let escaped = false;
  return (chunk) => {
    rest += chunk;
    const found: unknown[] = [];
    let from = 0;
    for (; at < rest.length; at += 1) {
      const c = rest[at]!;
      if (escaped) escaped = false;
      else if (inString) {
        if (c === '\\') escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = depth > 0;
      else if (c === '{') {
        if (depth === 0) from = at;
        depth += 1;
      } else if (c === '}' && depth > 0) {
        depth -= 1;
        if (depth === 0) {
          found.push(JSON.parse(rest.slice(from, at + 1)));
          from = at + 1;
        }
      }
    }
    rest = rest.slice(from);
    at = rest.length;
    return found;
  };
}

interface Item {
  readonly cpuTime?: number;
  readonly wallTime?: number;
  readonly outcome?: string;
  readonly executionModel?: string;
  readonly entrypoint?: string;
  readonly logs?: readonly { readonly message: unknown }[];
  readonly event?: { readonly request?: { readonly url?: string } } | null;
}

/** Only what is needed: the log also holds the address of the client. */
export function invocation(entry: unknown): Invocation | undefined {
  const { cpuTime, wallTime, outcome, executionModel, entrypoint, logs, event } = entry as Item;
  const address = event?.request?.url;
  if (address === undefined || !URL.canParse(address)) return undefined;
  const url = new URL(address);
  const id = url.searchParams.get('id');
  if (!id) return undefined;
  if (typeof cpuTime !== 'number' || typeof wallTime !== 'number') {
    throw new Error('the live log has no cpuTime and wallTime');
  }
  const inObject = executionModel === 'durableObject' || entrypoint === 'Account';
  const part = url.pathname === '/limit' ? 'limit' : inObject ? 'object' : 'worker';
  const said = [logs?.[0]?.message].flat()[0];
  const { same } = typeof said === 'string' && said.startsWith('{') ? JSON.parse(said) : {};
  return { id, part, cpuTime, wallTime, outcome: outcome ?? 'unknown', same };
}

/** A message of the live log about itself, such as the start or the end of its sampling mode. */
export interface Notice {
  readonly type: string;
  readonly message: string;
}

export function notice(entry: unknown): Notice | undefined {
  const event = (entry as { event?: unknown } | null)?.event;
  if (!event || typeof event !== 'object' || 'request' in event) return undefined;
  const { type, message } = event as { type?: unknown; message?: unknown };
  if (typeof type !== 'string' || typeof message !== 'string') return undefined;
  return { type, message };
}

// eslint-disable-next-line no-control-regex -- the colours of wrangler's warnings
const COLOURS = /\x1b\[[0-9;]*[A-Za-z]/g;

/**
 * What wrangler tail says besides the entries: its error output, such as a lost
 * connection, and its notices. Each line goes to `write` as it comes, with the
 * values in `hidden` blanked out.
 */
export class TailReport {
  readonly #write: (line: string) => void;
  readonly #hidden: readonly string[];
  #rest = '';
  readonly lines: string[] = [];
  readonly notices: Notice[] = [];

  constructor(write: (line: string) => void, hidden: readonly string[] = []) {
    this.#write = write;
    this.#hidden = hidden.filter(Boolean);
  }

  #clean(text: string): string {
    let clean = text.replace(COLOURS, '').trimEnd();
    for (const value of this.#hidden) clean = clean.split(value).join('[hidden]');
    return clean;
  }

  /** A piece of the error output, which may end in the middle of a line. */
  error(text: string): void {
    const lines = (this.#rest + text).split('\n');
    this.#rest = lines.pop()!;
    for (const line of lines) this.#line(line);
  }

  /** The error output has ended. */
  end(): void {
    if (this.#rest) this.#line(this.#rest);
    this.#rest = '';
  }

  #line(text: string): void {
    const line = this.#clean(text);
    if (!line.trim()) return;
    this.lines.push(line);
    this.#write(`error output: ${line}`);
  }

  notice({ type, message }: Notice): void {
    const clean = { type: this.#clean(type), message: this.#clean(message) };
    this.notices.push(clean);
    this.#write(`notice ${clean.type}: ${clean.message}`);
  }

  /** A few lines for the output of the run. */
  summary(file: string): string {
    const types = new Map<string, number>();
    for (const { type } of this.notices) types.set(type, (types.get(type) ?? 0) + 1);
    const notices = [...types].map(([type, count]) => `${count} ${type}`).join(', ') || 'none';
    const lost = this.lines.filter((line) => /connection lost|reconnect/i.test(line)).length;
    const shown = [...new Set(this.lines)].slice(0, 5).map((line) => `  ${line.slice(0, 200)}`);
    return [
      `Live log: notices ${notices}; ${this.lines.length} lines of error output, ` +
        `${lost} of them about a lost connection. In ${file}.`,
      ...shown,
    ].join('\n');
  }
}
