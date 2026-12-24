import { afterEach, expect, test, vi } from 'vitest';
import { createRoomStore } from '../../src/modules/sessions/roomStore.ts';
import { createPomodoroService } from '../../src/modules/sessions/pomodoro.ts';
import { fake, rows } from './fakes.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(cycleType: 'focus' | 'short_break') {
  vi.useFakeTimers();
  const store = createRoomStore();
  const meta = store.getOrCreateMeta('r');
  const emit = vi.fn();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const completeCycle = vi.fn(() => rows<never>());
  const timer = createPomodoroService({
    repo: fake({
      startCycle: () => rows({ id: 'c' }),
      pauseCycle: () => rows<never>(),
      resumeCycle: () => rows<never>(),
      completeCycle,
    }),
    isHost: async () => true,
  });
  const args = [store, 'u', { roomId: 'r', durationMinutes: 1, cycleType }, emit] as const;
  return { timer, args, meta, emit, log, completeCycle };
}

test.each([
  { path: 'start', cycleType: 'short_break', remaining: 60000 },
  { path: 'resume', cycleType: 'focus', remaining: 50000 },
] as const)('$path logs completion failure and still ends the cycle once', async ({ path, cycleType, remaining }) => {
  const { timer, args, meta, emit, log, completeCycle } = setup(cycleType);
  const error = new Error('db down');
  completeCycle.mockRejectedValueOnce(error);
  await timer.start(...args);
  if (path === 'resume') {
    await vi.advanceTimersByTimeAsync(10000);
    await timer.pause(...args);
    await timer.resume(...args);
  }
  emit.mockClear();
  await vi.advanceTimersByTimeAsync(remaining);
  expect(meta.pomodoro).toBeNull();
  expect(log).toHaveBeenCalledExactlyOnceWith('[socket pomodoro:ended]', error);
  expect(emit).toHaveBeenCalledExactlyOnceWith('pomodoro:ended', { roomId: 'r', cycleType });
});

test('successful completion emits ended once after sync without logging', async () => {
  const { timer, args, emit, log, completeCycle } = setup('focus');
  await timer.start(...args);
  await vi.advanceTimersByTimeAsync(60000);
  expect(completeCycle).toHaveBeenCalledExactlyOnceWith('c');
  expect(emit.mock.calls).toEqual([
    ['pomodoro:sync', expect.any(Object)],
    ['pomodoro:ended', { roomId: 'r', cycleType: 'focus' }],
  ]);
  expect(log).not.toHaveBeenCalled();
});
