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
