// Measures the Worker of the trial from outside: the client sends made-up
// walks, and the live log says what each request cost (ADR-1055).
/* eslint-disable @typescript-eslint/no-non-null-assertion -- a missing value ends the measurement */
import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { longest, longText, recording, segments, SENT } from '../cloudflare-fit/samples.ts';
import { NAME, SECRET_HEADER } from './contract.ts';
import { readiness } from './readiness.ts';
import { deadline, minutes, pacer, planned } from './pacing.ts';
import { invocation, notice, objects, TailReport, type Invocation } from './tail.ts';

/** Below the limit of the Worker, so that a run ends with a message and not with a refusal. */
const MOST = 2900;
const MOST_STORED = 20e6;
const MOST_BROKEN = 30;
const setting = (name: string, usual: number) => Number(process.env[name] || usual);
/** How often each kind of request is the first one after a pause. */
const ROUNDS = setting('ROUNDS', 2);
/** An unused object leaves the memory after 70 to 140 seconds. */
const IDLE = setting('IDLE_SECONDS', 150);
const WARM_UP = setting('WARM_UP', 100);
const SERIES = setting('SERIES', 60);
/** The live log comes a little after the answer. */
const LOG_SECONDS = 20;
/**
 * Least time between the starts of two requests. Sent one after the other
 * without a pause, the live log of the run of #120 kept the first 11 requests
 * of each series and then dropped most entries (ADR-1055).
 */
const SPACING_MS = setting('SPACING_MS', 2000);
/** A pause before each series, so that the live log can leave its sampling mode. */
const COOL_DOWN = setting('COOL_DOWN_SECONDS', 60);

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const at = (values: number[], share: number) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length * share)];

interface Asked {
  readonly id: string;
  /** Whether an object does the work, and not the Worker alone. */
  readonly inObject: boolean;
  readonly status: number;
  readonly text: string;
}

interface Kind {
  readonly name: string;
  readonly path: (run: number) => string;
  readonly body?: string | Uint8Array;
  /** What the object has to hold already; without it each first request goes to a new object. */
  readonly before?: { readonly path: string; readonly body: string | Uint8Array };
  readonly answer?: string;
}

const gzipped = SENT.gzip!(longest);
const KINDS: Kind[] = [
  { name: 'Request without work', path: () => 'discard' },
  { name: 'Pass 183 KB on to an object, unread', path: () => 'object/discard', body: longText },
  {
    name: 'Store the longest piece, gzipped by the app',
    // few keys, so that a series does not fill the storage
    path: (run) => `object/store-sent/gzip/${run % 8}`,
    body: gzipped,
  },
  {
    name: 'The same as plain JSON',
    path: (run) => `object/store/text/${run % 8}`,
    body: longText,
  },
  { name: 'First request, 5000 segments', path: () => 'object/begin', body: segments },
  {
    name: 'The same again, compared',
    path: () => 'object/begin-again',
    body: segments,
    before: { path: 'object/begin', body: segments },
  },
  {
    name: 'First request, 1000 segments',
    path: () => 'object/begin',
    body: JSON.stringify(recording(1000)),
  },
  {
    name: 'Download 5000 segments',
    path: () => 'object/recording',
    before: { path: 'object/begin', body: segments },
    answer: segments,
  },
  {
    name: 'Download the longest piece, as the app gzipped it',
    path: () => 'object/piece/sent/0',
    before: { path: 'object/store-sent/gzip/0', body: gzipped },
    answer: longText,
  },
];

/** The live log, matched to the requests by their ids. */
class Log {
  readonly #process: ChildProcess;
  readonly #found = new Map<string, Partial<Record<Invocation['part'], Invocation>>>();
  #ended: string | undefined;

  readonly report: TailReport;

  constructor(command: readonly string[], samples: string, report: TailReport) {
    this.report = report;
    this.#process = spawn(command[0]!, command.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    const cut = objects();
    this.#process.stderr!.setEncoding('utf8').on('data', (text: string) => report.error(text));
    this.#process.stderr!.on('end', () => report.end());
    this.#process.stdout!.setEncoding('utf8').on('data', (text: string) => {
      try {
        for (const entry of cut(text)) {
          const said = notice(entry);
          if (said) {
            report.notice(said);
            console.error(`live log: ${report.notices.at(-1)!.type}`);
            continue;
          }
          const one = invocation(entry);
          if (!one) continue;
          this.#found.set(one.id, { ...this.#found.get(one.id), [one.part]: one });
          appendFileSync(samples, `${JSON.stringify(one)}\n`);
        }
      } catch (error) {
        this.#ended ??= String(error);
      }
    });
    this.#process.on('error', (error) => (this.#ended ??= String(error)));
    this.#process.on(
      'exit',
      (code) => (this.#ended ??= `exit ${code}\n${report.lines.slice(-10).join('\n')}`),
    );
  }

  get(id: string) {
    return this.#found.get(id) ?? {};
  }

  has({ id, inObject }: Asked): boolean {
    const { worker, limit, object } = this.get(id);
    return Boolean(worker && limit && (object || !inObject));
  }

  /** Waits until everything about these requests has arrived, but no longer than this. */
  async settle(asked: readonly Asked[], seconds = LOG_SECONDS): Promise<void> {
    const until = Date.now() + seconds * 1000;
    do {
      if (this.#ended !== undefined) throw new Error(`the live log ended: ${this.#ended}`);
      await sleep(100);
    } while (!asked.every((one) => this.has(one)) && Date.now() < until);
  }

  /** wrangler removes its log session from the account when it is asked to stop. */
  async stop(): Promise<void> {
    if (this.#process.exitCode !== null || this.#process.signalCode !== null) return;
    const gone = new Promise((done) => this.#process.once('exit', done));
    this.#process.kill('SIGINT');
    await Promise.race([gone, sleep(10_000)]);
    this.#process.kill('SIGKILL');
  }
}

export interface Target {
  readonly origin: string;
  readonly secret: string;
  /** The command that prints the live log. */
  readonly tail: readonly string[];
  /** A file for the cost of every single request. */
  readonly samples: string;
  /** A file for what the live log says besides the entries. */
  readonly tailErrors: string;
}

export async function measure({
  origin,
  secret,
  tail,
  samples,
  tailErrors,
}: Target): Promise<void> {
  const started = Date.now();
  const run = started.toString(36);
  let sent = 0;
  let broken = 0;
  let stored = 0;
  const perRound =
    KINDS.length +
    KINDS.filter((kind) => !kind.before && kind.path(0).startsWith('object/')).length;
  const seconds = planned({
    rounds: ROUNDS * KINDS.length,
    perRound,
    idleSeconds: IDLE,
    kinds: KINDS.length,
    warmUp: WARM_UP,
    series: SERIES,
    spacingMs: SPACING_MS,
    coolDownSeconds: COOL_DOWN,
    logSeconds: LOG_SECONDS,
    // readiness up to 300 s, then at most 90 requests for the CPU limit, each with its wait for the log
    otherSeconds: 300 + 90 * (SPACING_MS / 1000 + 2) + 30,
  });
  const stop = started + deadline(seconds) * 1000;
  console.error(
    `The measurement takes up to ${minutes(seconds)} and is stopped after ${minutes(deadline(seconds))}: ` +
      `${ROUNDS * KINDS.length} rounds after ${IDLE} s, ${KINDS.length} series of ${WARM_UP + SERIES} ` +
      `requests after ${COOL_DOWN} s, ${SPACING_MS} ms between requests.`,
  );
  writeFileSync(samples, '');
  writeFileSync(tailErrors, '');
  const report = new TailReport(
    (line) => appendFileSync(tailErrors, `${new Date().toISOString()} ${line}\n`),
    [secret],
  );
  const log = new Log(tail, samples, report);
  const pace = pacer(SPACING_MS);

  const send = async (path: string, name: string, body?: string | Uint8Array): Promise<Asked> => {
    if (sent >= MOST) throw new Error(`stopped before request ${MOST + 1}`);
    if (Date.now() > stop) throw new Error(`stopped after ${minutes(deadline(seconds))}`);
    await pace();
    sent += 1;
    // no more than 20 characters together: the live log blanks out what looks like a key
    const id = `${run}-${sent}`;
    const begun = Date.now();
    const response = await fetch(`${origin}/${path}?name=${name}&id=${id}`, {
      // workers.dev refuses some default values of user-agent
      headers: { [SECRET_HEADER]: secret, 'user-agent': `${NAME}/1.0` },
      ...(body !== undefined && { method: 'POST', body: body as never }),
      redirect: 'error',
      signal: AbortSignal.timeout(180_000),
    });
    const text = await response.text();
    // when the request was sent and how long its answer took, for the pace of the next run
    const at = begun - started;
    const took = Date.now() - begun;
    appendFileSync(
      samples,
      `${JSON.stringify({ id, path, name, status: response.status, at, took })}\n`,
    );
    return { id, inObject: path.startsWith('object/'), status: response.status, text };
  };
  /** A lost connection must not end an hour of measuring, but is counted. */
  const ask = async (...args: Parameters<typeof send>): Promise<Asked> => {
    for (;;) {
      const asked = await send(...args).catch((error: unknown) => {
        broken += 1;
        if (sent >= MOST || broken > MOST_BROKEN) throw error;
        console.error(`${args[0]}: ${String(error)}`);
      });
      if (asked?.status === 429) {
        throw new Error('the Worker refuses: its total limit is reached');
      }
      if (asked) return asked;
      await sleep(2000);
    }
  };
  const mustAsk = async (...args: Parameters<typeof ask>): Promise<Asked> => {
    const asked = await ask(...args);
    if (asked.status !== 200) {
      throw new Error(`${args[0]}: ${asked.status} ${asked.text.slice(0, 300)}`);
    }
    return asked;
  };
  const store = (body: string | Uint8Array | undefined, sign = 1) => {
    stored += sign * (body?.length ?? 0);
    if (stored > MOST_STORED) throw new Error('more than 20 MB would be stored');
  };

  const first = new Map<Kind, Asked[]>(KINDS.map((kind) => [kind, []]));
  const fresh = new Map<Kind, Asked[]>(KINDS.map((kind) => [kind, []]));
  const later = new Map<Kind, Asked[]>(KINDS.map((kind) => [kind, []]));
  const check = (kind: Kind, asked: Asked) => {
    if (asked.status === 200 && kind.answer !== undefined && asked.text !== kind.answer) {
      throw new Error(`${kind.name}: not what was stored`);
    }
    // a refusal for its cost is a result, anything else a mistake
    if (asked.status !== 200 && asked.status < 500) {
      throw new Error(`${kind.name}: ${asked.status} ${asked.text.slice(0, 300)}`);
    }
  };

  try {
    // the address and the log need a moment after a deployment
    const ready = readiness(Date.now());
    for (let done = false; !done;) {
      const asked = await ask('object/discard', `walk-${run}-probe`);
      await log.settle([asked], 3);
      const logged = log.get(asked.id).worker !== undefined;
      if (logged) await log.settle([asked]);
      if (logged && !log.get(asked.id).object) {
        throw new Error('the live log shows the Worker, but not its objects');
      }
      done = ready({ status: asked.status, text: asked.text, logged, at: Date.now() });
      if (!done) await sleep(1000);
    }

    const held = (kind: Kind) => `walk-${run}-${KINDS.indexOf(kind)}`;
    for (const kind of KINDS) {
      if (!kind.before) continue;
      store(kind.before.body);
      await mustAsk(kind.before.path, held(kind), kind.before.body);
    }

    const rounds = ROUNDS * KINDS.length;
    for (let round = 0; round < rounds; round += 1) {
      console.error(`round ${round + 1} of ${rounds}, after ${IDLE} s without a request`);
      await sleep(IDLE * 1000);
      // each kind comes first in turn, because the first request also starts the Worker
      const order = KINDS.map((_, i) => KINDS[(i + round) % KINDS.length]!);
      const used: { name: string; body: Kind['body'] }[] = [];
      for (const [i, kind] of order.entries()) {
        const name = kind.before ? held(kind) : `new-${run}-${round}-${i}`;
        if (!kind.before && kind.path(0).startsWith('object/')) {
          store(kind.body);
          used.push({ name, body: kind.body });
        }
        const asked = await ask(kind.path(0), name, kind.body);
        check(kind, asked);
        (i === 0 ? first : fresh).get(kind)!.push(asked);
      }
      for (const { name, body } of used) {
        await mustAsk('object/clear', name);
        store(body, -1);
      }
      await log.settle([...first.values(), ...fresh.values()].flat());
    }

    for (const kind of KINDS) {
      console.error(`series: ${kind.name}, after ${COOL_DOWN} s without a request`);
      await sleep(COOL_DOWN * 1000);
      const name = kind.before ? held(kind) : `walk-${run}-series`;
      const keys = new Set<string>();
      for (let i = 0; i < WARM_UP + SERIES; i += 1) {
        const path = kind.path(i);
        if (!kind.before && !keys.has(path)) store(kind.body);
        keys.add(path);
        const asked = await ask(path, name, kind.body);
        check(kind, asked);
        if (i >= WARM_UP) later.get(kind)!.push(asked);
      }
      await log.settle(later.get(kind)!);
    }

    const all = [first, fresh, later].flatMap((asked) => [...asked.values()].flat());
    await log.settle(all);
    const lost = all.filter((asked) => !log.has(asked)).length;
    if (lost > all.length / 10) {
      const missing = (group: Map<Kind, Asked[]>) => {
        const asked = [...group.values()].flat();
        return `${asked.filter((one) => !log.has(one)).length} of ${asked.length}`;
      };
      throw new Error(
        `the live log lacks ${lost} of ${all.length} requests: after a pause ${missing(first)}, ` +
          `new object ${missing(fresh)}, later ${missing(later)}`,
      );
    }

    const cost = (part: Invocation['part'], asked: Asked[]) =>
      asked.flatMap(({ id }) => log.get(id)[part]?.cpuTime ?? []);
    const cell = (value: number | undefined) =>
      value === undefined ? '' : String(Math.round(value * 10) / 10);
    const cells = (part: Invocation['part'], kind: Kind) => {
      const paused = cost(part, first.get(kind)!);
      const others = cost(part, fresh.get(kind)!);
      const series = cost(part, later.get(kind)!);
      return [
        at(paused, 0.5),
        paused.length ? Math.max(...paused) : undefined,
        at(others, 0.5),
        others.length ? Math.max(...others) : undefined,
        at(series, 0.5),
        at(series, 0.9),
      ].map(cell);
    };
    console.log(
      `CPU time in ms, as Cloudflare reports it. After a pause: the first request after ${IDLE} s, ` +
        `${ROUNDS} of each kind. New object: ${ROUNDS * (KINDS.length - 1)} requests ${SPACING_MS / 1000} s after ` +
        `another one, to objects that were not in memory. Later: ${SERIES} requests after ${WARM_UP}. ` +
        'New code: how many of the first two groups met an isolate that had not done this work before. ' +
        'Not ok: requests with another outcome or status, of all.\n',
    );
    const table = (part: Invocation['part'], title: string) => {
      console.log(
        `| ${title} | After a pause | largest | New object | largest | Later | 90 % | New code | Not ok |\n` +
          '|---|---|---|---|---|---|---|---|---|',
      );
      for (const kind of KINDS) {
        const early = [...first.get(kind)!, ...fresh.get(kind)!];
        const every = [...early, ...later.get(kind)!];
        const logged = early.flatMap(({ id }) => log.get(id)[part] ?? []);
        if (part === 'object' && logged.length === 0) continue;
        const bad = every.filter(
          ({ id, status }) => status !== 200 || (log.get(id)[part]?.outcome ?? 'ok') !== 'ok',
        );
        const fresher = logged.filter(({ same }) => same === 0).length;
        console.log(
          `| ${[kind.name, ...cells(part, kind), `${fresher} of ${logged.length}`, bad.length].join(' | ')} |`,
        );
      }
      console.log('');
    };
    table('object', 'In the object');
    table('worker', 'In the Worker');
    const counting = cost('limit', all);
    console.log(
      `Counting a request in its own object: median ${cell(at(counting, 0.5))}, ` +
        `90 % ${cell(at(counting, 0.9))}. Missing in the live log: ${lost} of ${all.length}.\n`,
    );

    console.log('The limit of an object, with a loop that gets longer:\n');
    console.log('| Steps | CPU time | Wall time | Outcome | Status |\n|---|---|---|---|---|');
    const spinner = `walk-${run}-spin`;
    let accepted = 0;
    let refused: string | undefined;
    for (let steps = 1e6; steps < 1e11 && !refused && accepted < 40_000; steps *= 1.5) {
      for (let i = 0; i < (accepted < 100 ? 3 : 1) && !refused; i += 1) {
        const asked = await ask(`object/spin/${Math.round(steps)}`, spinner);
        await log.settle([asked]);
        const { object, worker } = log.get(asked.id);
        const outcome = object?.outcome ?? 'not in the log';
        console.log(
          `| ${Math.round(steps)} | ${cell(object?.cpuTime)} | ${cell(object?.wallTime)} | ${outcome} | ${asked.status} |`,
        );
        if (asked.status !== 200 || outcome !== 'ok') {
          refused = `${asked.status} ${asked.text.replace(/\s+/g, ' ').slice(0, 200)}; Worker: ${worker?.outcome}`;
        } else accepted = Math.max(accepted, object?.cpuTime ?? 0);
      }
    }
    console.log(
      refused
        ? `\nLongest accepted: ${cell(accepted)} ms. The first refusal: ${refused}`
        : `\nNo refusal up to ${cell(accepted)} ms.`,
    );
    const after = await ask('object/discard', spinner);
    console.log(`The next request to the same object: status ${after.status}.\n`);

    const put = await mustAsk('cache/put', `walk-${run}`);
    const matches: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      await sleep(1000);
      matches.push((await mustAsk('cache/match', `walk-${run}`)).text);
    }
    console.log(
      `Cache API: found in the request that stored it: ${put.text}; in the next ones: ${matches.join(', ')}.\n`,
    );
    console.log(
      `${sent} requests to the Worker, and up to twice as many to its objects. ` +
        `Lost connections: ${broken}.`,
    );
  } finally {
    await log.stop();
    console.error(log.report.summary(tailErrors));
  }
}
