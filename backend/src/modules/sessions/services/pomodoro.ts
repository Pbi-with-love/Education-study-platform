import { describeError, type Logger } from '../../../platform/logger.ts';
import type { PomodoroState, RoomPhase } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { stateOf } from '../policies/policy.ts';
import type { Cycle } from '../../../platform/socket.ts';
import type { SessionRepository, TimerRow } from '../repositories/repository.ts';
import { recordEvents } from '../../../platform/events.ts';
import type { Database } from '../../../platform/db.ts';
import type { SessionEvent } from './events.ts';

// The only way to complete cycles: a completed focus cycle writes its event in the same transaction.
export async function completeCycles(
  client: ReturnType<SessionRepository['within']>, tx: Database, roomId?: string,
) {
  const { rows } = await client.completeDueCycles(roomId);
  await recordEvents(tx, rows.filter((row) => row.cycle_type === 'focus').map((row): SessionEvent => ({
    type: 'focus.completed', roomId: row.room_id, sessionId: row.session_id,
    payload: { cycleId: row.id, startedAt: row.started_at, endedAt: row.ended_at },
  })));
  return rows;
}

export function timerState(row: TimerRow): PomodoroState | null {
  if (row.sync_status !== 'running' && row.sync_status !== 'paused') return null;
  return {
    roomId: row.room_id, cycleType: row.cycle_type, status: row.sync_status,
    endsAt: row.ends_at?.getTime() ?? null, remainingMs: row.remaining_ms,
  };
}

export function timerSnapshot(row: TimerRow & { phase: RoomPhase | null; stamp: Date }, chill: boolean) {
  return { phase: chill ? null : row.phase ?? 'PROBLEM', timer: timerState(row), serverTime: row.stamp.getTime() };
}

export function createPomodoroService({ repo, isChill, logger }: {
  logger?: Logger;
  repo: SessionRepository; isChill: (roomId: string, tx?: Database) => Promise<boolean>;
}) {
  async function command(
    action: 'start' | 'pause' | 'resume' | 'cancel', userId: string,
    { roomId, cycleType = 'focus', durationMinutes = 25 }: Cycle, sessionId: string | null,
  ) {
    const result = await repo.transaction(client => action === 'start'
      ? client.startCycle(roomId, userId, cycleType, durationMinutes)
      : client.changeCycle(roomId, action));
    if (!result.rowCount) {
      // A visible tab referencing a physically deleted session signals data loss.
      if (action === 'start' && sessionId && !(await repo.sessionExists(sessionId)).rowCount)
        throw Error('Missing session for timer');
      throw new AppError('INVALID_STATE');
    }
    return timerState(result.rows[0]);
  }

  async function complete() {
    const run = (roomId?: string) => repo.transaction((client, tx) => completeCycles(client, tx, roomId));
    try {
      return await run();
    } catch (error) {
      // The batch rolled back. Isolate a broken row so other rooms can still finish.
      logger?.error({ err: describeError(error) }, '[job timer]');
      const completed = [];
      for (const { room_id } of (await repo.dueRooms()).rows) {
        try {
          completed.push(...await run(room_id));
        } catch (error) {
          logger?.error({ roomId: room_id, err: describeError(error) }, '[job timer]');
        }
      }
      return completed;
    }
  }

  async function snapshot(roomId: string) {
    const row = (await repo.state(roomId)).rows[0];
    return timerSnapshot(row, await isChill(roomId));
  }

  async function rhythm(roomId: string, tx?: Database) {
    const row = (await (tx ? repo.within(tx) : repo).rhythm(roomId)).rows[0];
    if (!row) throw Error('Missing session for chat');
    if (row.ended) return { phase: 'PROBLEM' as const, onBreak: false };
    return { phase: await isChill(roomId, tx) ? null : row.phase, onBreak: stateOf(row.cycle_type) === 'break' };
  }

  async function setPhase(roomId: string, value: RoomPhase) {
    if (await isChill(roomId) || !(await repo.setPhase(roomId, value)).rowCount) throw new AppError('INVALID_STATE');
  }
  return { command, complete, snapshot, rhythm, setPhase };
}
