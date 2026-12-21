import { afterEach, expect, test, vi } from 'vitest';
import { createRoomStore } from '../../src/socket/roomStore.ts';
import { createRealtimeService } from '../../src/services/realtimeService.ts';
import { createPomodoroService } from '../../src/services/pomodoroService.ts';
import type { AiClient } from '../../src/ai/index.ts';
import { rows, fake } from './fakes.ts';
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function setup() {
  vi.useFakeTimers();
  const store = createRoomStore();
  const meta = store.getOrCreateMeta('r', 'Trees');
  const ai: AiClient = {
    warmup: async () => null,
    inactivityHint: vi.fn(async () => 'hint'),
    debateChallenge: vi.fn(async () => 'debate'),
    directReply: async () => null,
    privateReply: async () => null,
    clearRoomHistory: vi.fn(),
  };
  const service = createRealtimeService({ repo: fake({ persistChat: () => rows<never>() }), ai });
  const broadcast = vi.fn(async () => {});
  const chat = () => service.recordChat(store, broadcast, 'r', 's', 'u', 'Ada', 'hello');
  return { store, meta, service, ai, broadcast, chat };
}
test('votes toggle independently for each user', () => {
  const { service } = setup();
  const question = {
    id: 'q',
    body: '?',
    isAnonymous: false,
    senderName: 'Ada',
    senderUserId: 'u',
    voters: new Set<string>(),
    voteCount: 0,
    createdAt: '',
  };
  for (const id of ['a', 'b', 'a']) service.toggleVote(question, id);
  expect(question.voteCount).toBe(1);
  expect([...question.voters]).toEqual(['b']);
});
test.each([
  ['PROBLEM', 0.1, false],
  ['SOLUTION', 0.3, false],
  ['DISCUSSION', 0.29, true],
  ['SOLUTION', 0.1, true],
] as const)('debate in %s with random %s', async (phase, random, trigger) => {
  const { meta, ai, chat, broadcast } = setup();
  meta.phase = phase;
  vi.spyOn(Math, 'random').mockReturnValue(random);
  for (let i = 0; i < 4; i++) chat();
  await vi.advanceTimersByTimeAsync(2000);
  expect(ai.debateChallenge).not.toHaveBeenCalled();
  chat();
  await vi.advanceTimersByTimeAsync(1499);
  expect(ai.debateChallenge).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(ai.debateChallenge).toHaveBeenCalledTimes(trigger ? 1 : 0);
  if (trigger) expect(broadcast).toHaveBeenCalledWith('r', 's', 'debate');
});
test('activity resets the ten-minute hint and an empty room stops it', async () => {
  const { store, ai, broadcast, chat } = setup();
  store.getRoomState('r').set('socket', fake({ userId: 'u' }));
  chat();
  await vi.advanceTimersByTimeAsync(599999);
  chat();
  await vi.advanceTimersByTimeAsync(599999);
  expect(ai.inactivityHint).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(broadcast).toHaveBeenCalledWith('r', 's', 'hint');
  store.getRoomState('r').clear();
  await vi.advanceTimersByTimeAsync(600000);
  expect(ai.inactivityHint).toHaveBeenCalledTimes(1);
  expect(createRoomStore().roomMeta.size).toBe(0);
});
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
