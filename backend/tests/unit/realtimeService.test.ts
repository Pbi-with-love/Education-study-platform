import { afterEach, expect, test, vi } from 'vitest';
import { createRoomStore } from '../../src/modules/sessions/roomStore.ts';
import { createPomodoroService } from '../../src/modules/sessions/pomodoro.ts';
import { rows, fake } from './fakes.ts';
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function setup() {
  vi.useFakeTimers();
  const store = createRoomStore();
  const meta = store.getOrCreateMeta('r');
  return { store, meta };
}
test('paused time is preserved on resume, cancel prevents completion', async () => {
  const { store, meta } = setup();
  const emit = vi.fn();
  const update = vi.fn(() => rows<never>());
  const timer = createPomodoroService({
    repo: fake({
      startCycle: () => rows({ id: 'c' }),
      pauseCycle: update,
      resumeCycle: update,
      cancelCycle: update,
    }),
    isHost: async () => true,
  });
  const args = [store, 'u', { roomId: 'r', durationMinutes: 1 }, emit] as const;
  await timer.start(...args);
  vi.advanceTimersByTime(10000);
  await timer.pause(...args);
  expect(meta.pomodoro).toMatchObject({ status: 'paused', remainingMs: 50000, endsAt: null });
  vi.advanceTimersByTime(80000);
  await timer.resume(...args);
  expect(meta.pomodoro).toMatchObject({ status: 'running', remainingMs: null, endsAt: Date.now() + 50000 });
  await timer.cancel(...args);
  expect(meta.pomodoro).toBeNull();
  expect(update).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(60000);
  expect(emit).toHaveBeenCalledTimes(4);
  expect(emit).toHaveBeenLastCalledWith('pomodoro:ended', { roomId: 'r' });
});
