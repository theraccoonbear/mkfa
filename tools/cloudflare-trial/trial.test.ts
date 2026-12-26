import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NAME } from './contract.ts';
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
