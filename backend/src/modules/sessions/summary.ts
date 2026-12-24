import type { SessionSummary } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import { defaultAvatarUrl, type Identity } from '../identity/index.ts';
import type { Rooms } from '../rooms/index.ts';
import type { SessionRepository } from './repository.ts';

import type { QuestionPorts } from './service.ts';

export function createSummaryService(repo: SessionRepository, rooms: Pick<Rooms, 'isBanned' | 'roomTitles'>,
  publicProfiles: Identity['publicProfiles'], questionCounts: QuestionPorts['questionCounts']) {
  async function getSummary(sessionId: string, userId: string): Promise<SessionSummary> {
    const people = (await repo.studySessions({ sessionId })).rows;
    const me = people.find(person => person.userId === userId);
    if (!me) throw new AppError('SESSION_NOT_FOUND', 'Session not found.', 404);
    const { roomId, startedAt, endedAt } = me;
    if (await rooms.isBanned(roomId, userId)) throw new AppError('BANNED', 'You are banned from this room.', 403);
    const [titles, profiles, totals, questions] = await Promise.all([
      rooms.roomTitles([roomId]), publicProfiles(people.map(person => person.userId)), repo.goalSummary(sessionId, userId), questionCounts(sessionId),
    ]);
    const { goals, goalsDone, goalsTotal } = totals.rows[0];
    return {
      questions, sessionId, startedAt: startedAt.toISOString(), endedAt: endedAt?.toISOString() ?? null,
      room: { id: roomId, title: titles.get(roomId)!, goalsDone, goalsTotal },
      me: { studyMinutes: Math.round(me.studySeconds / 60), focusMinutes: Math.round(me.focusSeconds / 60), goals },
      participants: people.map(({ userId, focusSeconds }) => {
        const { username, displayName, avatarUrl } = profiles.get(userId)!;
        return { userId, username, displayName, avatarUrl: avatarUrl || defaultAvatarUrl(userId),
          focusMinutes: Math.round(focusSeconds / 60) };
      }),
    };
  }
  return { getSummary };
}
