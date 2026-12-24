import type { Database } from '../../platform/db.ts';
import { roomClosedError, type Rooms, type RoomSessions } from '../rooms/index.ts';
import type { SessionRepository } from './repository.ts';
export type JoinMessage = {
  id: string;
  body: string;
  messageType: string;
  createdAt: Date;
  senderUserId: string | null;
  senderName: string;
  senderAvatarUrl: string;
};
export type UnlockedAchievement = { name: string; description: string; code: string; rarity: string };
export type SessionPorts = {
  rooms: Pick<Rooms, 'admitMember' | 'touchMember' | 'requireSocketMember' | 'recheckSocketMember'>;
  recentMessages: (roomId: string, tx: Database) => Promise<JoinMessage[]>;
  unlockRoomMilestone: (userId: string, tx: Database) => Promise<UnlockedAchievement | null>;
};
export function createSessionService({
  repo,
  rooms,
  recentMessages,
  unlockRoomMilestone,
}: SessionPorts & { repo: SessionRepository }) {
  const startSession: RoomSessions['startSession'] = async (room, tx) => {
    const client = repo.within(tx);
    const session = (
      await client.openSession(
        room.id,
        room.hostUserId,
        room.title + ' Live Session',
        room.roomType === 'discussion' ? 'discussion' : 'focus',
      )
    ).rows[0];
    await client.insertAttendance(session.id, room.hostUserId, 'host');
    return session.id;
  };
  async function endSessions(roomId: string, tx: Database) {
    const client = repo.within(tx);
    await client.endSessions(roomId);
    await client.leaveAll(roomId);
  }
  async function busyRoomIds() {
    return (await repo.busy()).rows.map((row) => row.room_id);
  }
  async function liveSessions(ids: string[]) {
    const rows = ids.length ? (await repo.live([...new Set(ids)])).rows : [];
    return new Map(
      rows.map((row) => [row.room_id, { sessionId: row.id, participantCount: Number(row.count) }]),
    );
  }
  const places: RoomSessions['places'] = async (roomId, userId, tx) => {
    const { count, inside } = (await repo.within(tx).places(roomId, userId)).rows[0];
    return { insideCount: count, inside };
  };
  async function socketRoom(roomId: string, userId: string) {
    return repo.transaction(async (client, tx) => {
      await rooms.requireSocketMember(roomId, userId, tx);
      const session = (await client.activeSession(roomId)).rows[0];
      if (!session) throw roomClosedError();
      await client.insertAttendance(session.id, userId, 'viewer');
      return { roomId, sessionId: session.id };
    });
  }
  async function joinRoomById(userId: string, roomId: string, code?: string) {
    return repo.transaction(async (client, tx) => {
      const room = await rooms.admitMember(userId, roomId, tx, code);
      let session = (await client.activeSession(roomId)).rows[0];
      if (!session) {
        const opened = await client.openSession(roomId, userId, `${room.title} Live Session`, 'focus');
        session = opened.rows[0] ?? (await client.activeSession(roomId)).rows[0];
        if (!session) throw roomClosedError();
      }

      const sessionId = session.id;
      await client.insertAttendance(sessionId, userId, 'viewer');

      const messages = await recentMessages(roomId, tx);
      const unlockedAchievement = await unlockRoomMilestone(userId, tx);
      return {
        ok: true,
        room: { ...room, participantCount: 0, activeSessionId: sessionId },
        sessionId,
        unlockedAchievement,
        messages,
      };
    });
  }
  async function leaveRoomById(userId: string, roomId: string, sessionId: string) {
    await repo.leaveSession(sessionId, userId);

    await rooms.touchMember(roomId, userId);

    return { ok: true, message: 'Left room successfully.' };
  }

  async function studyMinutesByDay(userId: string) {
    return (await repo.durations(userId)).rows.map((row) => ({
      date: row.date,
      minutes: Number(row.minutes || 0),
    }));
  }
  async function totalStudyMinutes(userId: string) {
    return Number((await repo.total(userId)).rows[0]?.total_minutes || 0);
  }
  return {
    places,
    recheckSocketMember: rooms.recheckSocketMember,
    async closeAttendance(roomId: string, userId: string, tx: Database) {
      await repo.within(tx).leaveAll(roomId, userId);
    },
    socketRoom,
    joinRoomById,
    leaveRoomById,
    startSession,
    endSessions,
    busyRoomIds,
    liveSessions,
    studyMinutesByDay,
    totalStudyMinutes,
  };
}
export type SessionService = ReturnType<typeof createSessionService>;
