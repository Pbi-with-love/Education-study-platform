import type { RoomSnapshot } from '@nexus/contracts';
import { defaultAvatarUrl, type Identity } from '../identity/index.ts';
import type { Database } from '../../platform/db.ts';
import { roomClosedError, type Rooms, type RoomSessions, type ClosedStays } from '../rooms/index.ts';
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
export type PresencePorts = {
  publicProfiles: Identity['publicProfiles'];
  messagesWithReactions(roomId: string): Promise<RoomSnapshot['messages']>;
  visible(roomId?: string): { userId: string; sessionId: string }[];
  announce(roomId: string, closed: ClosedStays): void;
};
export type SessionPorts = {
  rooms: Pick<Rooms, 'lockRoom' | 'memberRoles' | 'admitMember' | 'touchMember' | 'requireSocketMember' | 'recheckSocketMember'>;
  recentMessages: (roomId: string, tx: Database) => Promise<JoinMessage[]>;
  unlockRoomMilestone: (userId: string, tx: Database) => Promise<UnlockedAchievement | null>;
};
export function createSessionService({
  repo,
  rooms,
  recentMessages,
  unlockRoomMilestone,
  presence,
}: SessionPorts & { repo: SessionRepository; presence?: PresencePorts }) {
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
  async function closeStays(
    roomId: string, tx: Database, reason: 'stale' | 'leave' | 'removal' | 'close',
    userId?: string,
  ): Promise<ClosedStays> {
    const client = repo.within(tx);
    const session = (await client.activeSession(roomId)).rows[0];
    if (!session) return { ended: false, users: [] };
    const visible = reason === 'leave' || reason === 'stale'
      ? presence!.visible(roomId).map((tab) => tab.userId) : [];
    const { rows } = await client.closeStays(session.id, userId, reason === 'stale', visible);
    const ended = (rows.length > 0 || reason === 'close') && !!(await client.endSession(session.id)).rowCount;
    return { ended, users: rows.filter((row) => row.seen).map((row) => row.user_id) };
  }

  async function finish(roomId: string, reason: 'stale' | 'leave', userId?: string) {
    const result = await repo.transaction(async (_, tx) => {
      await rooms.lockRoom(roomId, tx);
      return closeStays(roomId, tx, reason, userId);
    });
    presence!.announce(roomId, result);
    return result;
  }

  async function sweep(roomId?: string) {
    for (const row of (await repo.staleRooms(roomId)).rows) {
      try {
        await finish(row.room_id, 'stale');
      } catch (error) {
        // A join must finish its own sweep before admitting the user.
        if (roomId) throw error;
        console.error('[job attendance]', row.room_id, error);
      }
    }
  }

  async function attendance() {
    const visible = presence!.visible();
    await repo.heartbeat(visible.map((tab) => tab.sessionId), visible.map((tab) => tab.userId));
    await sweep();
  }

  async function confirm(roomId: string, userId: string, sessionId: string, dropping = false) {
    return repo.transaction(async (client, tx) => {
      await rooms.lockRoom(roomId, tx);
      const current = (await client.activeSession(roomId)).rows[0];
      if (current?.id !== sessionId) return;
      if (dropping && presence!.visible(roomId).some((tab) => tab.userId === userId)) return;
      return (await client.confirm(sessionId, userId)).rows[0];
    });
  }

  async function roster(roomId: string) {
    const [{ rows }, roles] = await Promise.all([repo.openStays(roomId), rooms.memberRoles([roomId])]);
    const ids = rows.flatMap((row) => row.seen && row.user_id ? [row.user_id] : []);
    const profiles = await presence!.publicProfiles(ids);
    const stays = ids.map((userId) => {
      const profile = profiles.get(userId)!;
      return { userId, ...profile, avatarUrl: profile.avatarUrl || defaultAvatarUrl(userId), seen: true };
    });
    return { stays, roles: roles.get(roomId)!, sessionId: rows[0]?.session_id ?? null };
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
    await repo.within(tx).activeSession(roomId);
    const { count, inside } = (await repo.within(tx).places(roomId, userId)).rows[0];
    return { insideCount: count, inside };
  };
  async function enter(client: ReturnType<SessionRepository['within']>, roomId: string,
    userId: string, title: string, http: boolean) {
    const session = (await client.activeSession(roomId)).rows[0]
      ?? (await client.openSession(roomId, userId, title + ' Live Session', 'focus')).rows[0];
    if (!session) throw roomClosedError();
    await client.insertAttendance(session.id, userId, 'viewer', http);
    return session.id;
  }

  async function socketRoom(roomId: string, userId: string, lurk = false) {
    await sweep(roomId);
    const result = await repo.transaction(async (client, tx) => {
      const room = await rooms.requireSocketMember(roomId, userId, tx, lurk);
      if (lurk) return { closed: await closeStays(roomId, tx, 'leave', userId), sessionId: null };
      return { sessionId: await enter(client, roomId, userId, room.title, false) };
    });
    if (result.closed) presence!.announce(roomId, result.closed);
    return { roomId, sessionId: result.sessionId };
  }

  async function joinRoomById(userId: string, roomId: string, code?: string) {
    await sweep(roomId);
    return repo.transaction(async (client, tx) => {
      const room = await rooms.admitMember(userId, roomId, tx, code);
      const sessionId = await enter(client, roomId, userId, room.title, true);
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
  async function leaveRoomById(userId: string, roomId: string) {
    await finish(roomId, 'leave', userId);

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
    closeAttendance: (roomId: string, userId: string, tx: Database) =>
      closeStays(roomId, tx, 'removal', userId),
    attendance,
    confirm,
    roster,
    leave: (roomId: string, userId: string) => finish(roomId, 'leave', userId),
    messages: (roomId: string) => presence!.messagesWithReactions(roomId),
    socketRoom,
    joinRoomById,
    leaveRoomById,
    startSession,
    endSessions: (roomId: string, tx: Database) => closeStays(roomId, tx, 'close'),
    busyRoomIds,
    liveSessions,
    studyMinutesByDay,
    totalStudyMinutes,
  };
}
export type SessionService = ReturnType<typeof createSessionService>;
