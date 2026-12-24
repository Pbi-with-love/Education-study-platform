import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createLoginLimit } from '../../src/modules/identity/loginLimit.ts';
import { AppError } from '../../src/platform/appError.ts';

const window = 15 * 60 * 1000;
let time = 0;
beforeEach(() => {
  time = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

const limiter = () => createLoginLimit(async () => { throw Error('Redis unavailable'); }, () => time);
const reject = (code: 'INVALID_CREDENTIALS' | 'RATE_LIMITED' | 'INTERNAL') => async () => {
  throw new AppError(code);
};
const wrong = reject('INVALID_CREDENTIALS');
const blocked = { code: 'RATE_LIMITED', message: 'Too many failed logins. Try again later.' };

test('parallel failures share ten places until the window ends', async () => {
  const limit = limiter();
  const login = vi.fn(wrong);
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => limit('a', login)));
  expect(login).toHaveBeenCalledTimes(10);
  expect(results.filter((r) => r.status === 'rejected' && r.reason.code === 'RATE_LIMITED')).toHaveLength(10);
  time = window - 1;
  await expect(limit('a', async () => 'in')).rejects.toMatchObject(blocked);
  time = window;
  expect(await limit('a', async () => 'in')).toBe('in');
});

test('only INVALID_CREDENTIALS stays counted', async () => {
  const limit = limiter();
  for (let i = 0; i < 25; i++) {
    expect(await limit('a', async () => 'in')).toBe('in');
    await expect(limit('a', reject('RATE_LIMITED'))).rejects.toMatchObject({ message: 'Too many requests. Try again later.' });
    await expect(limit('a', reject('INTERNAL'))).rejects.toMatchObject({ code: 'INTERNAL' });
  }
  for (let i = 0; i < 10; i++) await expect(limit('a', wrong)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  await expect(limit('a', wrong)).rejects.toMatchObject(blocked);
});

test('10,000 IPs are kept, and one more drops the oldest', async () => {
  const limit = limiter();
  const fail = (ip: string) => limit(ip, wrong).catch(() => {});
  for (let i = 0; i < 10; i++) await fail('first');
  for (let i = 0; i < 9999; i++) await fail('other' + i);
  await expect(limit('first', wrong)).rejects.toMatchObject(blocked);
  await fail('last');
  expect(await limit('first', async () => 'in')).toBe('in');
});

test('an attempt that ends after its window leaves the next window alone', async () => {
  const limit = limiter();
  let succeed = () => {};
  let started = () => {};
  const running = new Promise<void>((resolve) => { started = resolve; });
  const slow = limit('a', () => new Promise<void>((resolve) => { succeed = resolve; started(); }));
  await running;
  time = window;
  for (let i = 0; i < 10; i++) await expect(limit('a', wrong)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  succeed();
  await slow;
  await expect(limit('a', wrong)).rejects.toMatchObject(blocked);
});
