import { afterEach, expect, test, vi } from 'vitest';
import { createTicker } from '../../src/platform/ticker.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('ticks independently, shares a pending run and drains on permanent stop', async () => {
  vi.useFakeTimers();
  const ticker = createTicker();
  let release!: () => void;
  const slow = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
  const fast = vi.fn();
  ticker.add('slow', 10, slow);
  ticker.add('fast', 5, fast);
  ticker.start();
  await vi.advanceTimersByTimeAsync(9);
  expect(slow).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(11);
  const done = vi.fn();
  const running = ticker.run('slow').then(done);
  const stopping = ticker.stop().then(done);
  await vi.advanceTimersByTimeAsync(50);
  expect(done).not.toHaveBeenCalled();
  expect(slow).toHaveBeenCalledTimes(1);
  expect(fast).toHaveBeenCalledTimes(4);
  release();
  await Promise.all([running, stopping]);
  ticker.start();
  await ticker.run('fast');
  await vi.advanceTimersByTimeAsync(50);
  expect(fast).toHaveBeenCalledTimes(4);
});

test('failures are logged and do not cancel the next tick', async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const ticker = createTicker();
  const error = Error('fail');
  const job = vi.fn().mockImplementationOnce(() => { throw error; }).mockRejectedValueOnce(error);
  ticker.add('retry', 10, job);
  ticker.start();
  await vi.advanceTimersByTimeAsync(30);
  await ticker.stop();
  expect(job).toHaveBeenCalledTimes(3);
  expect(log.mock.calls).toEqual([['[job retry]', error], ['[job retry]', error]]);
});
