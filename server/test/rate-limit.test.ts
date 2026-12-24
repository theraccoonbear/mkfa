import { expect, test } from 'vitest';
import { RateLimiter } from '../src/rate-limit.ts';

test('each client has its own allowance, which returns with the next window', () => {
  let now = 0;
  const limiter = new RateLimiter([{ requests: 2, ms: 60_000 }], () => now);
  expect([limiter.take('192.0.2.1'), limiter.take('192.0.2.1')]).toEqual([0, 0]);
  now = 15_000;
  expect(limiter.take('192.0.2.1')).toBe(45);
  expect(limiter.take('192.0.2.2')).toBe(0);
  now = 60_000;
  expect(limiter.take('192.0.2.1')).toBe(0);
});

test('the longest wait counts when several limits are reached', () => {
  const limits = [
    { requests: 1, ms: 1000 },
    { requests: 1, ms: 5000 },
  ];
  const limiter = new RateLimiter(limits, () => 0);
  limiter.take('192.0.2.1');
  expect(limiter.take('192.0.2.1')).toBe(5);
});

test.each([
  ['2001:db8::1', '2001:db8:0:0:ffff::2', true],
  ['2001:db8:0:1::1', '2001:db8:0:2::1', false],
  ['::ffff:192.0.2.1', '192.0.2.1', true],
  ['::ffff:192.0.2.1', '::ffff:192.0.2.2', false],
])('%s and %s are the same client: %s', (first, second, same) => {
  const limiter = new RateLimiter([{ requests: 1, ms: 1000 }], () => 0);
  limiter.take(first);
  expect(limiter.take(second) > 0).toBe(same);
});
