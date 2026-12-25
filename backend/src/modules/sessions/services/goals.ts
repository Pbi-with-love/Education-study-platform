import type { Goal, GoalInput } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { recordEvents } from '../../../platform/events.ts';
import type { SessionEvent } from './events.ts';
import type { SessionRepository } from '../repositories/repository.ts';

type Sender = { roomId: string; sessionId: string; userId: string };
type Client = ReturnType<SessionRepository['within']>;
const missing = () => new AppError('GOAL_NOT_FOUND', 'Goal not found.', 404);

export function createGoalService(repo: SessionRepository) {
  async function goalsOf(sessionId: string) {
    const groups = new Map<string, Goal[]>();
    for (const { userId, ...goal } of (await repo.goals(sessionId)).rows) {
      const goals = groups.get(userId) ?? [];
      goals.push(goal);
      groups.set(userId, goals);
    }
    return Array.from(groups, ([userId, goals]) => ({ userId, goals }));
  }

  async function lock(client: Client, { roomId, sessionId, userId }: Sender) {
    const active = (await client.activeSession(roomId)).rows[0];
    if (!active || active.id !== sessionId) throw new AppError('INVALID_STATE', 'The session has ended.', 409);
    // A kick may have committed while the command waited for the session.
    if (!(await client.places(roomId, userId)).rows[0].inside) throw new AppError('NOT_IN_ROOM');
  }

  async function setGoals(sender: Sender, goals: GoalInput[]) {
    const { sessionId, userId } = sender;
    return repo.transaction(async client => {
      await lock(client, sender);
      // A fresh statement sees the previous tab's changes after a lock wait.
      const current = (await client.goals(sessionId, userId)).rows;
      const keep = goals.flatMap(goal => goal.id ?? []);
      if (keep.some(id => !current.some(row => row.id === id))) throw missing();
      await client.removeGoals(sessionId, userId, keep);
      for (const [index, { id, text }] of goals.entries()) {
        if (id) await client.editGoal(id, index + 1, text);
        else await client.addGoal(sessionId, userId, index + 1, text);
      }
      return (await client.goals(sessionId, userId)).rows.map(({ id, text, done }) => ({ id, text, done }));
    });
  }

  async function toggleGoal(sender: Sender, goalId: string, done: boolean) {
    const { sessionId, userId } = sender;
    return repo.transaction(async (client, tx) => {
      await lock(client, sender);
      const change = (await client.toggleGoal(sessionId, userId, goalId, done)).rows[0];
      const list = (await client.goals(sessionId, userId)).rows;
      if (!change) {
        if (!list.some(goal => goal.id === goalId)) throw missing();
        return;
      }
      if (change.first) {
        const event: SessionEvent = { ...sender, type: 'goal.completed', payload: { goalId } };
        await recordEvents(tx, [event]);
      }
      return list.map(({ id, text, done }) => ({ id, text, done }));
    });
  }

  return { setGoals, toggleGoal, goalsOf };
}
