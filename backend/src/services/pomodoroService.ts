import type { ServerToClientEvents } from '@nexus/contracts';
import type { RealtimeRepository } from '../repositories/realtimeRepository.ts';
import type { RoomStore } from '../socket/roomStore.ts';
import type { Cycle } from '../socket/types.ts';

type Emit = (...args:
  | ['pomodoro:sync', ...Parameters<ServerToClientEvents['pomodoro:sync']>]
  | ['pomodoro:ended', ...Parameters<ServerToClientEvents['pomodoro:ended']>]
) => void;

export function createPomodoroService({
  repo,
  isHost,
}: {
  repo: RealtimeRepository;
  isHost: (roomId: string, userId: string) => Promise<boolean>;
}) {
  async function start(
    store: RoomStore,
    userId: string,
    { roomId, sessionId, cycleType, durationMinutes }: Cycle,
    emit: Emit,
  ) {
    const { roomMeta, getOrCreateMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const validTypes = ['focus', 'short_break', 'long_break'];
    const type = cycleType && validTypes.includes(cycleType) ? cycleType : 'focus';
    const duration = Number(durationMinutes) > 0 ? Number(durationMinutes) : 25;

    const meta = getOrCreateMeta(roomId);

    // Storage requires whole minutes. Keep the requested precision for the timer.
    const result = await repo.startCycle(roomId, sessionId || null, userId, type, Math.ceil(duration));
    const cycleId = result.rows[0].id;

    // Cancel existing pomodoro if any
    if (meta.pomodoro?.timeoutId) {
      clearTimeout(meta.pomodoro.timeoutId);
    }

    const endsAt = Date.now() + duration * 60 * 1000;

    const timeoutId = setTimeout(
      async () => {
        const currentMeta = roomMeta.get(roomId);
        if (!currentMeta || currentMeta.pomodoro?.cycleId !== cycleId) return;
        currentMeta.pomodoro = null;

        if (cycleId) {
          try {
            await repo.completeCycle(cycleId);
          } catch (error) {
            console.error('[socket pomodoro:ended]', error);
          }
        }

        emit('pomodoro:ended', { roomId, cycleType: type });
      },
      duration * 60 * 1000,
    );

    meta.pomodoro = { cycleId, cycleType: type, endsAt, status: 'running', remainingMs: null, timeoutId };

    emit('pomodoro:sync', {
      roomId,
      cycleType: type,
      endsAt,
      status: 'running',
      remainingMs: null,
    });
  }
  async function pause(
    store: RoomStore,
    userId: string,
    { roomId }: Cycle,
    emit: Emit,
  ) {
    const { roomMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const meta = roomMeta.get(roomId);
    if (!meta?.pomodoro || meta.pomodoro.status !== 'running') return;

    const p = meta.pomodoro;
    if (p.cycleId) await repo.pauseCycle(p.cycleId);
    clearTimeout(p.timeoutId!);
    p.remainingMs = Math.max(0, p.endsAt! - Date.now());
    p.endsAt = null;
    p.status = 'paused';
    p.timeoutId = null;

    emit('pomodoro:sync', {
      roomId,
      cycleType: p.cycleType,
      endsAt: null,
      status: 'paused',
      remainingMs: p.remainingMs,
    });
  }
  async function resume(
    store: RoomStore,
    userId: string,
    { roomId }: Cycle,
    emit: Emit,
  ) {
    const { roomMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const meta = roomMeta.get(roomId);
    if (!meta?.pomodoro || meta.pomodoro.status !== 'paused') return;

    const p = meta.pomodoro;
    if (p.cycleId) await repo.resumeCycle(p.cycleId);
    const endsAt = Date.now() + (p.remainingMs || 0);
    const cycleId = p.cycleId;

    const timeoutId = setTimeout(async () => {
      const currentMeta = roomMeta.get(roomId);
      if (!currentMeta || currentMeta.pomodoro?.cycleId !== cycleId) return;
      currentMeta.pomodoro = null;

      if (cycleId) {
        try {
          await repo.completeCycle(cycleId);
        } catch (error) {
          console.error('[socket pomodoro:ended]', error);
        }
      }

      emit('pomodoro:ended', { roomId, cycleType: p.cycleType });
    }, p.remainingMs || 0);

    p.endsAt = endsAt;
    p.remainingMs = null;
    p.status = 'running';
    p.timeoutId = timeoutId;

    emit('pomodoro:sync', {
      roomId,
      cycleType: p.cycleType,
      endsAt,
      status: 'running',
      remainingMs: null,
    });
  }
  async function cancel(
    store: RoomStore,
    userId: string,
    { roomId }: Cycle,
    emit: Emit,
  ) {
    const { roomMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const meta = roomMeta.get(roomId);
    if (!meta?.pomodoro) return;

    const p = meta.pomodoro;
    if (p.cycleId) await repo.cancelCycle(p.cycleId);
    if (p.timeoutId) clearTimeout(p.timeoutId);

    meta.pomodoro = null;
    emit('pomodoro:ended', { roomId });
  }
  return { start, pause, resume, cancel };
}
