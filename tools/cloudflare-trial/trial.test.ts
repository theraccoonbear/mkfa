import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NAME } from './contract.ts';
import { deadline, pacer, planned } from './pacing.ts';
import { notThereYet, readiness } from './readiness.ts';
import { invocation, notice, objects, TailReport } from './tail.ts';

describe('the configuration of the trial', () => {
  const config = JSON.parse(readFileSync(new URL('wrangler.json', import.meta.url), 'utf8'));

  it('is for the trial alone, on workers.dev alone', () => {
    expect(config).toMatchObject({ name: NAME, workers_dev: true, preview_urls: false });
    for (const key of ['routes', 'route', 'triggers', 'env', 'd1_databases', 'kv_namespaces']) {
      expect(config).not.toHaveProperty(key);
    }
  });

  it('keeps no logs (ADR-1055)', () => {
    expect(config.observability).toEqual({
      enabled: false,
      logs: { enabled: false, invocation_logs: false },
      traces: { enabled: false },
      issues: { enabled: false },
    });
    expect(config).not.toHaveProperty('logpush');
    expect(config).not.toHaveProperty('tail_consumers');
  });
});

describe('the live log', () => {
  // the fields of https://developers.cloudflare.com/workers/runtime-apis/handlers/tail/#tailitems
  const item = {
    scriptName: NAME,
    outcome: 'ok',
    cpuTime: 3,
    wallTime: 12,
    executionModel: 'durableObject',
    logs: [{ level: 'log', timestamp: 1, message: ['{"same":0,"all":2}'] }],
    event: {
      request: {
        url: 'https://mkfa-trial.example.workers.dev/object/begin?name=walk-1&id=x-1',
        headers: { 'cf-connecting-ip': '192.0.2.1', 'user-agent': 'a "{" and a \\' },
      },
    },
  };

  it('is cut into objects wherever its parts end, between other lines', () => {
    const text = `a line\n${JSON.stringify(item, null, 2)}\n${JSON.stringify(item)}\n`;
    for (const size of [1, 7, text.length]) {
      const cut = objects();
      const found: unknown[] = [];
      for (let i = 0; i < text.length; i += size) found.push(...cut(text.slice(i, i + size)));
      expect(found).toEqual([item, item]);
    }
  });

  it('gives the cost of a request, and nothing about who asked', () => {
    expect(invocation(item)).toEqual({
      id: 'x-1',
      part: 'object',
      cpuTime: 3,
      wallTime: 12,
      outcome: 'ok',
      same: 0,
    });
    expect(invocation({ ...item, executionModel: 'stateless' })?.part).toBe('worker');
    const limit = { request: { url: 'https://mkfa-trial.example.workers.dev/limit?id=x-1' } };
    expect(invocation({ ...item, event: limit })?.part).toBe('limit');
  });

  it('ignores what is not a request of the measurement', () => {
    expect(invocation({ ...item, event: null })).toBeUndefined();
    const other = { request: { url: 'https://mkfa-trial.example.workers.dev/favicon.ico' } };
    expect(invocation({ ...item, event: other })).toBeUndefined();
  });

  it('refuses an entry without the CPU time', () => {
    expect(() => invocation({ ...item, cpuTime: undefined })).toThrow('no cpuTime');
  });
});

describe('the readiness after a deployment', () => {
  // the start of the page that workers.dev sent in a run of #120 for an address without a Worker
  const page =
    '<!DOCTYPE html>\n<!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]-->';
  const good = (at: number) => ({ status: 200, text: '', logged: true, at });
  const rule = { probes: 5, seconds: 5, deadline: 300 };

  it("tells Cloudflare's 404 page from the Worker's empty 404", () => {
    expect(notThereYet({ status: 404, text: page })).toBe(true);
    expect(notThereYet({ status: 404, text: '' })).toBe(false);
    expect(notThereYet({ status: 200, text: page })).toBe(false);
  });

  it('needs several good answers in a row, over some seconds', () => {
    const ready = readiness(0, rule);
    expect([0, 1000, 2000, 3000].map((at) => ready(good(at)))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    // five answers, but within four seconds
    expect(ready(good(4000))).toBe(false);
    expect(ready(good(5000))).toBe(true);
  });

  it("starts again after Cloudflare's 404 page or an answer missing in the live log", () => {
    const ready = readiness(0, rule);
    // the run of #120: a 404 page, one good answer, then the 404 page again
    expect(ready({ status: 404, text: page, logged: false, at: 0 })).toBe(false);
    expect(ready(good(1000))).toBe(false);
    expect(ready({ status: 404, text: page, logged: false, at: 2000 })).toBe(false);
    for (const at of [3000, 4000, 5000, 6000]) expect(ready(good(at))).toBe(false);
    expect(ready({ ...good(7000), logged: false })).toBe(false);
    for (const at of [8000, 9000, 10000, 11000]) expect(ready(good(at))).toBe(false);
    expect(ready(good(13000))).toBe(true);
  });

  it('ends at any other answer, and at the deadline', () => {
    expect(() => readiness(0, rule)({ status: 404, text: '', logged: false, at: 0 })).toThrow(
      '404',
    );
    expect(() => readiness(0, rule)({ status: 500, text: 'x', logged: true, at: 0 })).toThrow(
      '500',
    );
    const ready = readiness(0, rule);
    expect(ready({ status: 404, text: page, logged: false, at: 299_000 })).toBe(false);
    expect(() => ready({ status: 404, text: page, logged: false, at: 301_000 })).toThrow('300 s');
  });
});

describe('what the live log says besides the entries', () => {
  // the message of wrangler 4.177.0 when the connection drops, coloured as in a terminal
  const lost =
    '\x1b[33m▲ [WARNING]\x1b[0m Tail connection lost. Reconnecting (attempt 1 of 5) in 1s...';

  it('tells its notices from the entries of requests', () => {
    // the shape that wrangler's prettyPrintLogs recognises as information about the tail
    expect(notice({ event: { type: 'overload', message: 'sampling' } })).toEqual({
      type: 'overload',
      message: 'sampling',
    });
    expect(notice({ event: { request: { url: 'https://x' }, type: 'a', message: 'b' } })).toBe(
      undefined,
    );
    expect(notice({ event: null })).toBeUndefined();
    expect(notice(null)).toBeUndefined();
  });

  it('keeps the error output line by line, without colours and without the secret', () => {
    const written: string[] = [];
    const report = new TailReport((line) => written.push(line), ['s3cret']);
    report.error(lost.slice(0, 20));
    report.error(`${lost.slice(20)}\n\nsent s3cr`);
    report.error('et\nunfinished');
    report.end();
    report.notice({ type: 'overload', message: 'the secret s3cret' });
    expect(written).toEqual([
      'error output: ▲ [WARNING] Tail connection lost. Reconnecting (attempt 1 of 5) in 1s...',
      'error output: sent [hidden]',
      'error output: unfinished',
      'notice overload: the secret [hidden]',
    ]);
    expect(report.summary('tail-errors.log')).toBe(
      [
        'Live log: notices 1 overload; 3 lines of error output, 1 of them about a lost connection. In tail-errors.log.',
        '  ▲ [WARNING] Tail connection lost. Reconnecting (attempt 1 of 5) in 1s...',
        '  sent [hidden]',
        '  unfinished',
      ].join('\n'),
    );
  });

  it('says so when there was nothing', () => {
    expect(new TailReport(() => undefined).summary('f')).toBe(
      'Live log: notices none; 0 lines of error output, 0 of them about a lost connection. In f.',
    );
  });
});

describe('the pace of the measurement', () => {
  it('keeps the starts of requests apart, and does not wait after a longer gap', async () => {
    let clock = 0;
    const waits: number[] = [];
    const pace = pacer(
      2000,
      () => clock,
      async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    );
    await pace();
    clock += 500;
    await pace();
    clock += 3000;
    await pace();
    expect(waits).toEqual([1500]);
    expect(clock).toBe(5000);
  });

  it('knows the length of a run before it starts', () => {
    const plan = {
      rounds: 18,
      perRound: 14,
      idleSeconds: 150,
      kinds: 9,
      warmUp: 100,
      series: 60,
      spacingMs: 2000,
      coolDownSeconds: 60,
      logSeconds: 20,
      otherSeconds: 690,
    };
    // 18 × (150 + 14 × 2 + 20) + 9 × (60 + 160 × 2 + 20) + 20 + 690
    expect(planned(plan)).toBe(3564 + 3600 + 710);
    expect(planned({ ...plan, spacingMs: 0, coolDownSeconds: 0 })).toBe(18 * 170 + 9 * 20 + 710);
    expect(deadline(7874)).toBe(Math.ceil(7874 * 1.25 + 600));
  });
});
