import { createHash } from 'node:crypto';
import type { MediaAccess } from '../../media/index.ts';
import { admissionError, createAdmission } from './admission.ts';
import { asEntry, seatId } from '../repositories/seats.ts';
import { AppError } from '../../../platform/appError.ts';
import { describeError, type Logger } from '../../../platform/logger.ts';
import { controllerOf, stateOf } from '../policies/policy.ts';
import type { AvatarLook, EntryStatus, PomodoroCycleType, RoomSeating, RoomSnapshot } from '@nexus/contracts';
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
  retained?: boolean;
  closedHolds?: string[];
  expired?: boolean;
  timerEnded?: { cycleType?: PomodoroCycleType };
};
// Entry inputs hold invite codes and room text, and are only ever compared.
const digest = (input?: string) => input === undefined ? null : createHash('sha256').update(input).digest('hex');
export type QuestionPorts = {
  roomQuestions(sessionId: string, userId: string): Promise<Pick<RoomSnapshot, 'questions' | 'myQuestions'>>;
  questionCounts(sessionId: string): Promise<{ total: number; answered: number }>;
};
export type PresencePorts = {
  publicProfiles: Identity['publicProfiles'];
  messagesWithReactions(roomId: string): Promise<RoomSnapshot['messages']>;
  visible(roomId?: string): { userId: string; sessionId: string; holdId?: string }[];
  peer(roomId: string, holdId: string): boolean;
  publishSeating(roomId: string): void | Promise<void>;
  announce(roomId: string, closed: Departure): void;
};
export type SessionPorts = {
  suspendedIds?: Identity['suspendedIds'];
  rooms: Pick<Rooms, 'isChill' | 'isBanned' | 'roomTitles' | 'lockRoom' | 'memberRoles' | 'admitMember' | 'checkEntryAccount' | 'touchMember' | 'requireSocketMember' | 'recheckSocketMember' | 'groupIdOf' | 'groupRoomIds'>;
  recentMessages: (roomId: string, tx: Database) => Promise<JoinMessage[]>;
};
export function createSessionService({
  media,
  claim = createAdmission(),
  logger,
  looks,
  repo,
  rooms,
  recentMessages, suspendedIds,
  presence,
}: SessionPorts & { claim?: ReturnType<typeof createAdmission>; logger?: Logger; looks?: (ids: string[], tx: Database) => Promise<Map<string, AvatarLook>>; media?: Pick<MediaAccess, 'markClosed' | 'markUser' | 'userLeft'>; repo: SessionRepository; presence?: PresencePorts }) {
  const startSession: RoomSessions['startSession'] = async (room, tx, requestId, input) => {
    const client = repo.within(tx);
    return asEntry(await reserve(client, tx, room.id, room.hostUserId, room.title, room.capacity,
      'host', 'create', requestId, input, ['discussion', 'chill'].includes(room.roomType) ? 'discussion' : 'focus'));
  };
  // The one place that opens a session. Undefined when the room has one already.
  async function openSession(client: ReturnType<SessionRepository['within']>, tx: Database,
    roomId: string, userId: string, title: string, mode: string) {
    const session = (await client.openSession(roomId, userId, title + ' Live Session', mode)).rows[0];
    if (session) await record(tx, [{ type: 'session.started', roomId, sessionId: session.id, userId }]);
    return session;
  }
  const record = (tx: Database, events: SessionEvent[]) => recordEvents(tx, events);
  async function closeStays(
    roomId: string, tx: Database, reason: 'stale' | 'leave' | 'removal' | 'close',
    userId?: string, holdId?: string,
  ): Promise<Departure> {
    const client = repo.within(tx);
    const session = (await client.activeSession(roomId)).rows[0];
    if (!session) return { ended: false, users: [] };
    if (reason === 'leave' && holdId && presence!.peer(roomId, holdId))
      return { ended: false, users: [], retained: true };
    const { rows } = await client.closeStays(session.id, userId, reason === 'stale', holdId);
    if (rows.length) await client.bumpSeating(roomId);
    for (const { user_id } of rows) await media?.markUser(tx, roomId, user_id);
    const users = rows.filter(row => row.seen).map(row => row.user_id);
    if (!rows.length && reason !== 'close') return { ended: false, users };
    const events: SessionEvent[] = rows.map((row) => ({
      type: 'session.left', roomId, sessionId: session.id, userId: row.user_id,
      payload: { joinedAt: row.joined_at, leftAt: row.left_at },
    }));
    const result = await endSession(client, tx, roomId, session.id, events);
    await record(tx, events);
    return { users, ...result, closedHolds: rows.map(row => row.id), expired: reason === 'stale' };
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

  async function finish(roomId: string, reason: 'stale' | 'leave', userId?: string, holdId?: string) {
    const result = await repo.transaction(async (_, tx) => {
      await rooms.lockRoom(roomId, tx);
      return closeStays(roomId, tx, reason, userId, holdId);
    });
    await announce(roomId, result);
    return result;
  }

  function isStoreFailure(error: unknown) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    return !/^[0-9A-Z]{5}$/.test(code) || /^(08|57|58)/.test(code);
  }

  async function sweep() {
    for (const { room_id: roomId } of (await repo.staleRooms()).rows) {
      try {
        await finish(roomId, 'stale');
      } catch (error) {
        if (isStoreFailure(error)) throw error;
        logger?.error({ roomId, err: describeError(error) }, '[job attendance]');
      }
    }
  }

  let recovering = true;
  async function attendance() {
    try {
      if (recovering) await sweep();
      const observedAt = new Date();
      const holds = presence!.visible().flatMap(tab => tab.holdId ? [tab.holdId] : []);
      if (holds.length) await repo.heartbeat(holds, observedAt);
      await sweep();
      recovering = false;
    } catch (error) {
      // Keep database-wide failures separate from validation errors on a healthy connection.
      recovering ||= isStoreFailure(error);
      throw error;
    }
  }

  async function disconnected(roomId: string, holdId: string, observedAt: Date) {
    const changed = await repo.transaction(async (client, tx) => {
      await rooms.lockRoom(roomId, tx);
      if (presence!.visible(roomId).some(tab => tab.holdId === holdId)) return false;
      if (!(await client.stampDrop(holdId, observedAt)).rowCount) return false;
      await client.bumpSeating(roomId);
      return true;
    });
    if (changed) await presence!.publishSeating(roomId);
  }

  async function seating(roomId: string, sessionId: string, tx: Database, connecting?: string): Promise<RoomSeating> {
    const client = repo.within(tx);
    const holds = (await client.roomHolds(roomId)).filter(hold => hold.confirmed && hold.session_id === sessionId);
    const saved = await looks!(holds.map(hold => hold.user_id), tx);
    const connected = new Set(presence!.visible(roomId).map(tab => tab.holdId));
    return {
      roomId, sessionId, seatRevision: await client.seatRevision(roomId),
      seats: holds.map(hold => ({
        seatId: asEntry(hold).seatId, userId: hold.user_id,
        connected: connected.has(hold.id) || hold.id === connecting, look: saved.get(hold.user_id)!,
      })),
    };
  }

  async function requireHold(client: ReturnType<SessionRepository['within']>, roomId: string, userId: string,
    holdId: string, requestId?: string) {
    const hold = await client.hold(userId);
    if (hold?.id !== holdId || hold.room_id !== roomId) throw admissionError('INVALID_STATE');
    if (requestId) {
      const attempt = await client.attempt(userId, requestId);
      if (!attempt || attempt.cancelled || attempt.hold_id !== holdId) throw admissionError('INVALID_STATE');
    }
    return hold;
  }

  async function confirmSeat(roomId: string, userId: string, holdId: string, requestId: string | undefined,
    ensureVisit: () => void) {
    return repo.transaction(async (client, tx) => {
      await rooms.requireSocketMember(roomId, userId, tx);
      const hold = await requireHold(client, roomId, userId, holdId, requestId);
      ensureVisit();
      if (!(await client.confirm(holdId)).rowCount) throw admissionError('INVALID_STATE');
      const changed = !hold.confirmed || !presence!.visible(roomId).some(tab => tab.holdId === holdId);
      if (changed) await client.bumpSeating(roomId);
      ensureVisit();
      return { seen: hold.confirmed, changed };
    });
  }

  async function readySeat(roomId: string, userId: string, holdId: string, requestId: string | undefined, tx: Database) {
    await rooms.recheckSocketMember(roomId, userId, false, undefined, tx);
    const hold = await requireHold(repo.within(tx), roomId, userId, holdId, requestId);
    if (!hold.confirmed) throw admissionError('INVALID_STATE');
    const projection = await seating(roomId, hold.session_id, tx, hold.id);
    const currentRoster = await roster(roomId, tx);
    if (currentRoster.sessionId !== hold.session_id || !projection.seats.some(seat => seat.userId === userId))
      throw admissionError('INVALID_STATE');
    return { seating: projection, roster: currentRoster };
  }

  async function readSeating(roomId: string, sessionId: string, send: (projection: RoomSeating, tx: Database) => Promise<void>) {
    return repo.transaction(async (client, tx) => {
      await rooms.lockRoom(roomId, tx);
      if ((await client.activeSession(roomId)).rows[0]?.id !== sessionId) return;
      await send(await seating(roomId, sessionId, tx), tx);
    });
  }

  function announce(roomId: string, closed: Departure) {
    if (closed.retained) return;
    presence!.announce(roomId, closed);
    if (closed.closedHolds?.length) return presence!.publishSeating(roomId);
  }

  async function holdMatches(roomId: string, userId: string, holdId: string, tx: Database) {
    const hold = await repo.within(tx).hold(userId);
    return hold?.room_id === roomId && hold.id === holdId && hold.confirmed;
  }

  async function appearanceChanged(userId: string, tx: Database) {
    const client = repo.within(tx);
    const prior = await client.hold(userId);
    if (!prior?.confirmed) return;
    await rooms.lockRoom(prior.room_id, tx);
    if ((await client.hold(userId))?.id !== prior.id) return;
    await client.bumpSeating(prior.room_id);
    return () => presence!.publishSeating(prior.room_id);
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

  async function roster(roomId: string, tx?: Database) {
    const { rows } = await (tx ? repo.within(tx) : repo).openStays(roomId);
    const roles = await rooms.memberRoles([roomId], tx);
    const ids = rows.flatMap((row) => row.seen && row.user_id ? [row.user_id] : []);
    const profiles = await presence!.publicProfiles(ids, tx);
    const stays = ids.map((userId) => {
      const profile = profiles.get(userId)!;
      return { userId, ...profile, avatarUrl: profile.avatarUrl || defaultAvatarUrl(userId), seen: true };
    });
    return { stays, roles: roles.get(roomId)!, sessionId: rows[0]?.session_id ?? null,
      groupId: await rooms.groupIdOf(roomId, tx) };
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
  type Client = ReturnType<SessionRepository['within']>;
  type Notify = (roomId: string, closed: Departure) => void;

  async function lockRooms(client: Client, tx: Database, userId: string, roomId?: string) {
    const previous = await client.priorRoom(userId);
    const ordered = [...new Set([previous, roomId].filter((id): id is string => !!id))].sort();
    for (const id of ordered) await rooms.lockRoom(id, tx);
    return ordered;
  }

  async function reap(ordered: string[], tx: Database, notify: Notify) {
    for (const roomId of ordered) {
      // A session ended outside closeStays must not keep its chairs.
      await repo.within(tx).closeEndedStays(roomId);
      if ((await repo.within(tx).staleRooms(roomId)).rowCount)
        notify(roomId, await closeStays(roomId, tx, 'stale'));
    }
  }

  async function reserve(client: Client, tx: Database, roomId: string, userId: string, title: string,
    capacity: number, role: 'host' | 'viewer', action: 'create' | 'join' | 'socket', requestId?: string,
    input?: string, mode = 'focus') {
    let hold = await client.hold(userId);
    const attempt = requestId ? await client.attempt(userId, requestId) : undefined;
    if (attempt) {
      if (attempt.cancelled || attempt.room_id !== roomId || attempt.hold_id !== hold?.id ||
        (action !== 'socket' && (attempt.action !== action || attempt.input !== digest(input))))
        throw admissionError('INVALID_STATE');
      return hold!;
    }
    if (hold && hold.room_id !== roomId) throw admissionError('ALREADY_SEATED');
    if (!hold) {
      const chair = await client.availableChair(roomId, capacity);
      if (chair === undefined) throw new AppError('ROOM_FULL', 'This room is full.', 409);
      const session = (await client.activeSession(roomId)).rows[0]
        ?? await openSession(client, tx, roomId, userId, title, mode);
      if (!session) throw roomClosedError();
      const stay = (await client.insertAttendance(session.id, userId, role, roomId, chair, !requestId)).rows[0];
      await record(tx, [{ type: 'session.joined', roomId, sessionId: session.id, userId,
        payload: { joinedAt: stay.joined_at } }]);
      const revision = await client.bumpSeating(roomId);
      hold = { id: stay.id, user_id: userId, room_id: roomId, session_id: session.id,
        seat_number: chair, confirmed: false, seat_revision: String(revision), legacy_owner: !requestId };
    } else if (!hold.confirmed && !requestId && !hold.legacy_owner) {
      // A legacy caller can adopt a pending hold, but has no public cancellation key.
      await client.markLegacyOwner(hold.id);
    }
    if (requestId) await client.bindAttempt(userId, requestId, hold, action, digest(input));
    return hold;
  }

  const prepareCreate: RoomSessions['prepareCreate'] = async (userId, tx, requestId, input, notify) => {
    const client = repo.within(tx);
    await client.lockAdmission(userId);
    const attempt = requestId ? await client.attempt(userId, requestId) : undefined;
    const ordered = await lockRooms(client, tx, userId, attempt?.room_id ?? undefined);
    if (attempt) {
      if (attempt.room_id) await rooms.requireSocketMember(attempt.room_id, userId, tx);
      const hold = await client.hold(userId);
      if (!hold || attempt.cancelled || attempt.action !== 'create' || attempt.input !== digest(input) || attempt.hold_id !== hold.id)
        throw admissionError('INVALID_STATE');
      return asEntry(hold);
    }
    await reap(ordered, tx, notify);
    if (await client.hold(userId)) throw admissionError('ALREADY_SEATED');
  };

  function afterEntry(closed: [string, Departure][]) {
    for (const [roomId, departed] of closed) void announce(roomId, departed);
  }

  async function socketRoom(roomId: string, userId: string, lurk = false, code?: string,
    requestId?: string, acquire?: () => void) {
    const closed: [string, Departure][] = [];
    const result = await repo.transaction(async (client, tx) => {
      await rooms.checkEntryAccount(userId, tx);
      await client.lockAdmission(userId);
      const ordered = await lockRooms(client, tx, userId, roomId);
      const { room, passViewer } = await rooms.requireSocketMember(roomId, userId, tx, lurk, code);
      acquire?.();
      const revision = room.preview_revision ?? 0;
      if (lurk) {
        if (await client.hold(userId)) throw admissionError('INVALID_STATE');
        return { sessionId: null, revision, passViewer };
      }
      await reap(ordered, tx, (id, departure) => closed.push([id, departure]));
      const hold = await reserve(client, tx, roomId, userId, room.title, room.max_capacity, 'viewer', 'socket', requestId);
      return { sessionId: hold.session_id, holdId: hold.id, revision, passViewer };
    });
    afterEntry(closed);
    return { roomId, ...result };
  }

  async function joinRoomById(userId: string, roomId: string, code?: string, silent = false, requestId?: string) {
    const closed: [string, Departure][] = [];
    let release: (() => void) | undefined;
    try {
      const result = await repo.transaction(async (client, tx) => {
        await rooms.checkEntryAccount(userId, tx);
        await client.lockAdmission(userId);
        const ordered = await lockRooms(client, tx, userId, roomId);
        const room = await rooms.admitMember(userId, roomId, tx, code, silent);
        release = claim(userId, roomId, silent);
        let entry;
        if (silent) {
          if (await client.hold(userId)) throw admissionError('INVALID_STATE');
        } else {
          await reap(ordered, tx, (id, departure) => closed.push([id, departure]));
          entry = asEntry(await reserve(client, tx, roomId, userId, room.title, room.maxCapacity,
            'viewer', 'join', requestId, code));
        }
        const live = (await client.state(roomId)).rows[0];
        const sessionId = live.session_id;
        const messages = await recentMessages(roomId, tx);
        return {
          ok: true,
          room: { ...room, state: stateOf(live.cycle_type), participantCount: 0, activeSessionId: sessionId },
          sessionId, unlockedAchievement: null, messages, ...(entry && { entry }),
        };
      });
      afterEntry(closed);
      if (!silent) await presence!.publishSeating(roomId);
      return result;
    } finally { release?.(); }
  }

  async function ownedEntry(userId: string, requestId: string, cancel: boolean) {
    const released = { requestId, state: 'released' as const };
    let closed: [string, Departure] | undefined;
    const entry = await repo.transaction(async (client, tx): Promise<EntryStatus> => {
      await rooms.checkEntryAccount(userId, tx);
      await client.lockAdmission(userId);
      const attempt = await client.attempt(userId, requestId);
      if (!attempt && !cancel) throw new AppError('ENTRY_NOT_FOUND', 'Entry not found.', 404);
      if (attempt?.cancelled) return released;
      if (attempt?.room_id && attempt.hold_id) {
        await rooms.lockRoom(attempt.room_id, tx);
        const hold = await client.hold(userId);
        if (hold?.id === attempt.hold_id) {
          try {
            await rooms.requireSocketMember(hold.room_id, userId, tx);
          } catch (error) {
            if (!(error instanceof AppError) || !['ROOM_CLOSED', 'ROOM_NOT_FOUND', 'BANNED', 'NOT_A_MEMBER',
              'INVITE_REQUIRED'].includes(error.code)) throw error;
            return released;
          }
          if (!cancel || hold.confirmed) return { requestId, ...asEntry(hold) };
          await client.cancelAttempt(userId, requestId);
          if (!hold.legacy_owner && !await client.hasAttempts(hold.id))
            closed = [hold.room_id, await closeStays(hold.room_id, tx, 'removal', userId, hold.id)];
          return released;
        }
      }
      if (cancel) await client.cancelAttempt(userId, requestId);
      return released;
    });
    if (closed) await announce(...closed);
    return { ok: true, entry };
  }

  const entryConflicts: RoomSessions['entryConflicts'] = async (roomId, userId, capacity) => {
    const hold = await repo.hold(userId);
    const join = claim.conflict(userId, roomId, false)
      ?? (hold && hold.room_id !== roomId ? 'ALREADY_SEATED' : null)
      ?? (!hold && (await repo.roomHolds(roomId)).length >= capacity ? 'ROOM_FULL' : null);
    return { join, silent: claim.conflict(userId, roomId, true) ?? (hold ? 'INVALID_STATE' : null) };
  };

  async function leaveRoomById(userId: string, roomId: string) {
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
  async function studyTimes(roomIds: string[], tx: Database) {
    const rows = await repo.within(tx).studyTimes(roomIds);
    return new Map(rows.map(row => [row.room_id,
      { lastStayAt: row.last_stay?.getTime() ?? null, live: row.live, held: row.held }]));
  }
  async function seatedHolds(roomIds: string[], tx: Database) {
    return (await repo.within(tx).confirmedHolds(roomIds)).map(row =>
      ({ holdId: row.id, roomId: row.room_id, userId: row.user_id, seatId: seatId(row.seat_number) }));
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
    controls, lockDiscussion, holdMatches, appearanceChanged,
    confirmSeat, readySeat, disconnected, readSeating, prepareCreate, claim, entryConflicts, announce, ownedEntry,
    roster,
    leave: (roomId: string, userId: string, holdId: string) => finish(roomId, 'leave', userId, holdId),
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
    openRooms, longestPresent, exportData, studyTimes, seatedHolds,
    seatedRooms: (userIds: string[]) => repo.confirmedRooms(userIds),
  };
}
export type SessionService = ReturnType<typeof createSessionService>;
