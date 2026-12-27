import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NAME } from './contract.ts';
import { notThereYet, readiness } from './readiness.ts';
import { invocation, objects } from './tail.ts';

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
