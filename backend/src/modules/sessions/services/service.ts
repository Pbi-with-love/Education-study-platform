import type { MediaAccess } from '../../media/index.ts';
import { describeError, type Logger } from '../../../platform/logger.ts';
import { AppError } from '../../../platform/appError.ts';
import { controllerOf, stateOf } from '../policies/policy.ts';
import type { PomodoroCycleType, RoomSnapshot } from '@nexus/contracts';
import { defaultAvatarUrl, type Identity } from '../../identity/index.ts';
import type { Database } from '../../../platform/db.ts';
import { roomClosedError, type Rooms, type RoomSessions, type ClosedStays } from '../../rooms/index.ts';
import type { SessionRepository } from '../repositories/repository.ts';
import { recordEvents } from '../../../platform/events.ts';
import type { SessionEvent } from './events.ts';
import { completeCycles, timerSnapshot } from './pomodoro.ts';
export type JoinMessage = {
  questionId: string | null;
  id: string;
  body: string;
  messageType: string;
  createdAt: Date;
  senderUserId: string | null;
  senderName: string;
  senderAvatarUrl: string | null;
};
export type Departure = ClosedStays & {
  sessionId?: string;
  resetPhase?: boolean;
  timerEnded?: { cycleType?: PomodoroCycleType };
};
export type QuestionPorts = {
  roomQuestions(sessionId: string, userId: string): Promise<Pick<RoomSnapshot, 'questions' | 'myQuestions'>>;
  questionCounts(sessionId: string): Promise<{ total: number; answered: number }>;
};
export type PresencePorts = {
  publicProfiles: Identity['publicProfiles'];
  messagesWithReactions(roomId: string): Promise<RoomSnapshot['messages']>;
  visible(roomId?: string): { userId: string; sessionId: string }[];
  announce(roomId: string, closed: Departure): void;
};
export type SessionPorts = {
  suspendedIds?: Identity['suspendedIds'];
  rooms: Pick<Rooms, 'isChill' | 'isBanned' | 'roomTitles' | 'lockRoom' | 'memberRoles' | 'admitMember' | 'touchMember' | 'requireSocketMember' | 'recheckSocketMember' | 'groupIdOf' | 'groupRoomIds'>;
  recentMessages: (roomId: string, tx: Database) => Promise<JoinMessage[]>;
};
export function createSessionService({
  media,
  repo,
  rooms,
  recentMessages, suspendedIds,
  presence, logger,
}: SessionPorts & { media?: Pick<MediaAccess, 'markClosed' | 'markUser' | 'userLeft'>; repo: SessionRepository; logger?: Logger; presence?: PresencePorts }) {
  const startSession: RoomSessions['startSession'] = async (room, tx) => {
    const client = repo.within(tx);
    const session = (await openSession(client, tx, room.id, room.hostUserId, room.title,
      ['discussion', 'chill'].includes(room.roomType) ? 'discussion' : 'focus'))!;
    await insertStay(client, tx, room.id, session.id, room.hostUserId, 'host');
    return session.id;
  };
  // The one place that opens a session. Undefined when the room has one already.
  async function openSession(client: ReturnType<SessionRepository['within']>, tx: Database,
    roomId: string, userId: string, title: string, mode: string) {
    const session = (await client.openSession(roomId, userId, title + ' Live Session', mode)).rows[0];
    if (session) await record(tx, [{ type: 'session.started', roomId, sessionId: session.id, userId }]);
    return session;
  }
  async function insertStay(client: ReturnType<SessionRepository['within']>, tx: Database,
    roomId: string, sessionId: string, userId: string, role: string, refresh = false) {
    const stay = (await client.insertAttendance(sessionId, userId, role, refresh)).rows[0];
    if (stay?.inserted) await record(tx, [
      { type: 'session.joined', roomId, sessionId, userId, payload: { joinedAt: stay.joined_at } },
    ]);
  }
  const record = (tx: Database, events: SessionEvent[]) => recordEvents(tx, events);
  async function closeStays(
    roomId: string, tx: Database, reason: 'stale' | 'leave' | 'removal' | 'close',
    userId?: string,
  ): Promise<Departure> {
    const client = repo.within(tx);
    const session = (await client.activeSession(roomId)).rows[0];
    if (!session) return { ended: false, users: [] };
    const visible = reason === 'leave' || reason === 'stale'
      ? presence!.visible(roomId).map((tab) => tab.userId) : [];
    const { rows } = await client.closeStays(session.id, userId, reason === 'stale', visible);
    const affected = new Set(rows.map(row => row.user_id));
    if (userId) affected.add(userId);
    for (const id of affected) await media?.markUser(tx, roomId, id);
    const users = rows.filter(row => row.seen).map(row => row.user_id);
    if (!rows.length && reason !== 'close') return { ended: false, users };
    const events: SessionEvent[] = rows.map((row) => ({
      type: 'session.left', roomId, sessionId: session.id, userId: row.user_id,
      payload: { joinedAt: row.joined_at, leftAt: row.left_at },
    }));
    const result = await endSession(client, tx, roomId, session.id, events);
    await record(tx, events);
    return { users, ...result };
  }

  async function endSession(client: ReturnType<SessionRepository['within']>, tx: Database,
    roomId: string, sessionId: string, events: SessionEvent[]) {
    const session = (await client.endSession(sessionId)).rows[0];
    if (!session) return { ended: false };
    await media?.markClosed(tx, roomId);
    const result: Omit<Departure, 'users'> = { ended: true, sessionId, resetPhase: session.phase !== 'PROBLEM' };
    if ((await client.lockCycle(roomId)).rowCount) {
      const completed = (await completeCycles(client, tx, roomId))[0];
      if (completed) result.timerEnded = { cycleType: completed.cycle_type };
      else if ((await client.cancelSessionCycle(sessionId)).rowCount) result.timerEnded = {};
    }
    events.push({ type: 'session.ended', roomId, sessionId, payload: { endedAt: session.ended_at } });
    return result;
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
        logger?.error({ roomId: row.room_id, err: describeError(error) }, '[job attendance]');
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

  async function lockDiscussion(roomId: string, sessionId: string, userId: string, tx: Database) {
    const client = repo.within(tx);
    const current = (await client.activeSession(roomId)).rows[0];
    if (current?.id !== sessionId) return;
    if (!(await client.places(roomId, userId)).rows[0].inside) throw new AppError('NOT_IN_ROOM');
    return current.phase;
  }

  async function controls(roomIds: string[], tx?: Database) {
    const [{ rows }, roles] = await Promise.all([
      (tx ? repo.within(tx) : repo).controlStays(roomIds), rooms.memberRoles(roomIds, tx),
    ]);
    const hosts = [...roles.values()].flatMap(members =>
      [...members].flatMap(([id,role]) => role === 'host' ? [id] : []));
    const unavailable = hosts.length ? await suspendedIds?.(hosts,tx) : undefined;
    const byRoom = new Map<string, typeof rows>();
    for (const row of rows) {
      const group = byRoom.get(row.room_id) ?? [];
      group.push(row);
      byRoom.set(row.room_id, group);
    }
    return (roomId: string, tabs: { userId: string; socketId?: string }[]) => {
      const members = roles.get(roomId)!;
      const host = [...members].find(([, role]) => role === 'host')?.[0] ?? null;
      const stays = byRoom.get(roomId) ?? [];
      const away = host && unavailable?.has(host) ? null : stays.find(row => row.user_id === host)?.away_ms ?? null;
      const visible = new Set(tabs.filter(tab => tab.socketId).map(tab => tab.userId));
      const candidates = stays.flatMap(({ user_id: userId, joined }) => {
        const role = members.get(userId);
        return role && role !== 'host' && joined !== null && visible.has(userId)
          ? [{ role, userId, joinedAt: joined }] : [];
      });
      return controllerOf(host, tabs.some(tab => tab.userId === host), away, candidates);
    };
  }

  async function roster(roomId: string) {
    const [{ rows }, roles] = await Promise.all([repo.openStays(roomId), rooms.memberRoles([roomId])]);
    const ids = rows.flatMap((row) => row.seen && row.user_id ? [row.user_id] : []);
    const profiles = await presence!.publicProfiles(ids);
    const stays = ids.map((userId) => {
      const profile = profiles.get(userId)!;
      return { userId, ...profile, avatarUrl: profile.avatarUrl || defaultAvatarUrl(userId), seen: true };
    });
    return { stays, roles: roles.get(roomId)!, sessionId: rows[0]?.session_id ?? null,
      groupId: await rooms.groupIdOf(roomId) };
  }

  function onlineBySession() {
    const users = new Map<string, Set<string>>();
    for (const { sessionId, userId } of presence!.visible()) {
      const session = users.get(sessionId) ?? new Set<string>();
      session.add(userId);
      users.set(sessionId, session);
    }
    return users;
  }
  const livePreview: RoomSessions['livePreview'] = async (roomId, userId) => {
    const row = (await repo.state(roomId)).rows[0];
    const { inside, count } = (await repo.places(roomId, userId)).rows[0];
    return {
      sessionId: row.session_id, inside, insideCount: count,
      online: row.session_id ? onlineBySession().get(row.session_id)?.size ?? 0 : 0,
      state: stateOf(row.cycle_type), ...timerSnapshot(row, await rooms.isChill(roomId)),
    };
  };
  const liveRooms: RoomSessions['liveRooms'] = async (tx) => {
    const { rows } = await (tx ? repo.within(tx) : repo).liveRooms();
    const users = onlineBySession();
    return new Map(rows.map(row => [row.room_id, {
      sessionId: row.id, online: users.get(row.id)?.size ?? 0, state: stateOf(row.cycle_type),
    }]));
  };
  const places: RoomSessions['places'] = async (roomId, userId, tx) => {
    await repo.within(tx).activeSession(roomId);
    const { count, inside } = (await repo.within(tx).places(roomId, userId)).rows[0];
    return { insideCount: count, inside };
  };
  async function enter(client: ReturnType<SessionRepository['within']>, tx: Database, roomId: string,
    userId: string, title: string, http: boolean) {
    const session = (await client.activeSession(roomId)).rows[0]
      ?? await openSession(client, tx, roomId, userId, title, 'focus');
    if (!session) throw roomClosedError();
    await insertStay(client, tx, roomId, session.id, userId, 'viewer', http);
    return session.id;
  }

  async function checkPendingSeat(client: ReturnType<SessionRepository['within']>, roomId: string, userId: string) {
    if ((await client.pendingSeatElsewhere(roomId, userId)).rowCount)
      throw new AppError('INVALID_STATE', 'Leave your current room and role before joining another.', 409);
  }

  async function socketRoom(roomId: string, userId: string, lurk = false, code?: string) {
    if (!lurk) await sweep(roomId);
    const result = await repo.transaction(async (client, tx) => {
      const { room, passViewer } = await rooms.requireSocketMember(roomId, userId, tx, lurk, code);
      const revision = room.preview_revision ?? 0;
      if (lurk) {
        await checkPendingSeat(client, roomId, userId);
        return { closed: passViewer ? undefined : await closeStays(roomId, tx, 'leave', userId),
          sessionId: null, revision, passViewer };
      }
      return { sessionId: await enter(client, tx, roomId, userId, room.title, false), revision, passViewer };
    });
    if (result.closed) presence!.announce(roomId, result.closed);
    return { roomId, sessionId: result.sessionId, revision: result.revision, passViewer: result.passViewer };
  }

  async function joinRoomById(userId: string, roomId: string, code?: string, silent = false) {
    if (!silent) await sweep(roomId);
    return repo.transaction(async (client, tx) => {
      const room = await rooms.admitMember(userId, roomId, tx, code, silent);
      if (silent) await checkPendingSeat(client, roomId, userId);
      else await enter(client, tx, roomId, userId, room.title, true);
      const live = (await client.state(roomId)).rows[0];
      const sessionId = live.session_id;
      const messages = await recentMessages(roomId, tx);
      return {
        ok: true,
        room: { ...room, state: stateOf(live.cycle_type), participantCount: 0, activeSessionId: sessionId },
        sessionId,
        unlockedAchievement: null,
        messages,
      };
    });
  }
  async function leaveRoomById(userId: string, roomId: string) {
    await finish(roomId, 'leave', userId);
    media?.userLeft(roomId, userId);

    await rooms.touchMember(roomId, userId);

    return { ok: true, message: 'Left room successfully.' };
  }

  async function studyDays(userId: string, timeZone: string, since: Date | null, tx?: Database) {
    return (await (tx ? repo.within(tx) : repo).studyDays(userId, timeZone, since)).rows;
  }
  async function studySessions(userId: string, tx?: Database) {
    return (await (tx ? repo.within(tx) : repo).studySessions({ userId })).rows;
  }
  async function studyTotals(userId: string, tx?: Database) {
    return (await (tx ? repo.within(tx) : repo).studyTotals(userId)).rows[0];
  }
  const openStaySince = async (userId: string) => (await repo.openStaySince(userId)).rows[0].since;
  async function openRooms(userId: string, tx: Database) {
    return (await repo.within(tx).openRooms(userId)).rows.map(row => row.room_id);
  }
  async function longestPresent(roomId: string, userId: string, tx: Database) {
    const users = presence!.visible(roomId).map(tab => tab.userId).filter(id => id !== userId);
    return (await repo.within(tx).longestStay(roomId, users)).rows[0]?.user_id;
  }
  const exportData = (userId: string, tx: Database) => repo.within(tx).ownData(userId);
  async function sessionUserIds(sessionId: string, tx?: Database) {
    return (await (tx ? repo.within(tx) : repo).sessionUserIds(sessionId)).rows.map((row) => row.user_id);
  }
  return {
    places,
    recheckSocketMember: rooms.recheckSocketMember,
    closeAttendance: (roomId: string, userId: string, tx: Database) =>
      closeStays(roomId, tx, 'removal', userId),
    attendance,
    controls, lockDiscussion,
    confirm,
    roster,
    leave: (roomId: string, userId: string) => finish(roomId, 'leave', userId),
    messages: (roomId: string) => presence!.messagesWithReactions(roomId),
    socketRoom,
    joinRoomById,
    leaveRoomById,
    startSession,
    endSessions: (roomId: string, tx: Database) => closeStays(roomId, tx, 'close'),
    livePreview, liveRooms,
    studyDays,
    studySessions,
    studyTotals,
    openStaySince,
    sessionUserIds,
    openRooms, longestPresent, exportData,
  };
}
export type SessionService = ReturnType<typeof createSessionService>;
