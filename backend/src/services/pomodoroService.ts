import type { RealtimeRepository } from '../repositories/realtimeRepository.ts';
import type { RoomStore } from '../socket/roomStore.ts';
import type { Cycle } from '../socket/types.ts';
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
    emit: (event: string, payload: object) => void,
  ) {
    const { roomMeta, getOrCreateMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const validTypes = ['focus', 'short_break', 'long_break'];
    const type = cycleType && validTypes.includes(cycleType) ? cycleType : 'focus';
    const duration = Number(durationMinutes) > 0 ? Number(durationMinutes) : 25;

    const meta = getOrCreateMeta(roomId);

    // Cancel existing pomodoro if any
    if (meta.pomodoro?.timeoutId) {
      clearTimeout(meta.pomodoro.timeoutId);
    }

    const endsAt = Date.now() + duration * 60 * 1000;

    let cycleId: string | null = null;
    try {
      const result = await repo.startCycle(roomId, sessionId || null, userId, type, duration);
      cycleId = result.rows[0].id;
    } catch (_) {}

    const timeoutId = setTimeout(
      async () => {
        const currentMeta = roomMeta.get(roomId);
        if (!currentMeta || currentMeta.pomodoro?.cycleId !== cycleId) return;
        currentMeta.pomodoro = null;

        if (cycleId) {
          try {
            await repo.completeCycle(cycleId);
          } catch (_) {}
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
    emit: (event: string, payload: object) => void,
  ) {
    const { roomMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const meta = roomMeta.get(roomId);
    if (!meta?.pomodoro || meta.pomodoro.status !== 'running') return;

    const p = meta.pomodoro;
    clearTimeout(p.timeoutId!);
    p.remainingMs = Math.max(0, p.endsAt! - Date.now());
    p.endsAt = null;
    p.status = 'paused';
    p.timeoutId = null;

    if (p.cycleId) {
      try {
        await repo.pauseCycle(p.cycleId);
      } catch (_) {}
    }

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
    emit: (event: string, payload: object) => void,
  ) {
    const { roomMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const meta = roomMeta.get(roomId);
    if (!meta?.pomodoro || meta.pomodoro.status !== 'paused') return;

    const p = meta.pomodoro;
    const endsAt = Date.now() + (p.remainingMs || 0);
    const cycleId = p.cycleId;

    const timeoutId = setTimeout(async () => {
      const currentMeta = roomMeta.get(roomId);
      if (!currentMeta || currentMeta.pomodoro?.cycleId !== cycleId) return;
      currentMeta.pomodoro = null;

      if (cycleId) {
        try {
          await repo.completeCycle(cycleId);
        } catch (_) {}
      }

      emit('pomodoro:ended', { roomId, cycleType: p.cycleType });
    }, p.remainingMs || 0);

    p.endsAt = endsAt;
    p.remainingMs = null;
    p.status = 'running';
    p.timeoutId = timeoutId;

    if (p.cycleId) {
      try {
        await repo.resumeCycle(p.cycleId);
      } catch (_) {}
    }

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
    emit: (event: string, payload: object) => void,
  ) {
    const { roomMeta } = store;
    if (!roomId) return;

    if (!(await isHost(roomId, userId))) return;

    const meta = roomMeta.get(roomId);
    if (!meta?.pomodoro) return;

    const p = meta.pomodoro;
    if (p.timeoutId) clearTimeout(p.timeoutId);

    if (p.cycleId) {
      try {
        await repo.cancelCycle(p.cycleId);
      } catch (_) {}
    }

    meta.pomodoro = null;
    emit('pomodoro:ended', { roomId });
  }
  return { start, pause, resume, cancel };
}
