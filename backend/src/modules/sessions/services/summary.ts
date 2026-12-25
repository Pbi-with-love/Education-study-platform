import type { GroupLastSessionResponse, SessionSummary } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { defaultAvatarUrl, type Identity } from '../../identity/index.ts';
import type { Rooms } from '../../rooms/index.ts';
import type { Groups } from '../../groups/index.ts';
import type { SessionRepository } from '../repositories/repository.ts';

import type { QuestionPorts } from './service.ts';

export function createSummaryService(repo: SessionRepository,
  rooms: Pick<Rooms, 'isBanned' | 'roomTitles' | 'groupRoomIds'>,
  publicProfiles: Identity['publicProfiles'], questionCounts: QuestionPorts['questionCounts'],
  groups: Pick<Groups, 'requireMember'>) {
  /** What was measured of a session; `userId` only picks whose goal texts come along. */
  async function measure(sessionId: string, userId: string,
    people: Awaited<ReturnType<SessionRepository['studySessions']>>['rows']) {
    const [profiles, totals, questions] = await Promise.all([
      publicProfiles(people.map(person => person.userId)), repo.goalSummary(sessionId, userId), questionCounts(sessionId),
    ]);
    const participants = people.map(({ userId, focusSeconds }) => {
      const { username, displayName, avatarUrl } = profiles.get(userId)!;
      return { userId, username, displayName, avatarUrl: avatarUrl || defaultAvatarUrl(userId),
        focusMinutes: Math.round(focusSeconds / 60) };
    });
    return { ...totals.rows[0], questions, participants };
  }

  async function getSummary(sessionId: string, userId: string): Promise<SessionSummary> {
    const people = (await repo.studySessions({ sessionId })).rows;
    const me = people.find(person => person.userId === userId);
    if (!me) throw new AppError('SESSION_NOT_FOUND', 'Session not found.', 404);
    const { roomId, startedAt, endedAt } = me;
    if (await rooms.isBanned(roomId, userId)) throw new AppError('BANNED', 'You are banned from this room.', 403);
    const [titles, { goals, goalsDone, goalsTotal, questions, participants }] = await Promise.all([
      rooms.roomTitles([roomId]), measure(sessionId, userId, people),
    ]);
    return {
      questions, sessionId, startedAt: startedAt.toISOString(), endedAt: endedAt?.toISOString() ?? null,
      room: { id: roomId, title: titles.get(roomId)!, goalsDone, goalsTotal },
      me: { studyMinutes: Math.round(me.studySeconds / 60), focusMinutes: Math.round(me.focusSeconds / 60), goals },
      participants,
    };
  }
  async function getGroupLastSession(groupId: string, userId: string): Promise<GroupLastSessionResponse> {
    const members = await groups.requireMember(groupId, userId);
    const sessionId = (await repo.lastStudied(await rooms.groupRoomIds(groupId))).rows[0]?.id;
    if (!sessionId) return { ok: true, lastSession: null };
    const people = (await repo.studySessions({ sessionId })).rows;
    const { startedAt, endedAt } = people[0];
    const { goalsDone, goalsTotal, questions, participants } = await measure(sessionId, userId, people);
    const ids = new Set(members.map(member => member.userId));
    const named = participants.filter(person => ids.has(person.userId));
    return { ok: true, lastSession: { sessionId, startedAt: startedAt.toISOString(), endedAt: endedAt!.toISOString(),
      goalsDone, goalsTotal, questions, participants: named, guestCount: participants.length - named.length } };
  }
  return { getSummary, getGroupLastSession };
}
