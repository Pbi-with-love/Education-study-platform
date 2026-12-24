import { expect, test } from 'vitest';
import { slidingWindow } from '../../src/platform/limiter.ts';
test('each key gets a sliding window and refusals do not extend it', () => {
  let time = 0;
  const allow = slidingWindow(2, 5000, () => time);
  expect(allow('a')).toBe(true);
  time = 1000;
  expect(allow('a')).toBe(true);
  time = 4999;
  expect(allow('a')).toBe(false);
  expect(allow('b')).toBe(true);
  time = 5000;
  expect(allow('a')).toBe(true);
  expect(allow('a')).toBe(false);
  time = 6000;
  expect(allow('a')).toBe(true);
});
