import type { ErrorCode, MemberCommand, RoomsQuery, RoomState, RoomPhase, PomodoroState } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { RoomRepository, RoomRow, LiveRooms } from '../repositories/repository.ts';
import type { Database } from '../../../platform/db.ts';
import type { Identity } from '../../identity/index.ts';
import type { Groups, GroupRoom } from '../../groups/index.ts';
import * as policy from '../policies/policy.ts';
import crypto from 'node:crypto';
const defaultCapacity = 10;
export type ClosedStays = { ended: boolean; users: string[] };
export type RoomSessions = {
  places(roomId: string, userId: string, tx: Database): Promise<{ insideCount: number; inside: boolean }>;
  startSession(
    room: { id: string; title: string; roomType: string; hostUserId: string },
    tx: Database,
  ): Promise<string>;
  closeAttendance(roomId: string, userId: string, tx: Database): Promise<ClosedStays>;
  memberChanged(roomId: string, userId: string): Promise<void>;
  removeSockets(roomId: string, userId: string, reason: 'kicked' | 'banned' | 'left_group', result: ClosedStays): void;
  endSessions(roomId: string, tx: Database): Promise<ClosedStays>;
  openRooms(userId: string, tx: Database): Promise<string[]>;
  longestPresent(roomId: string, userId: string, tx: Database): Promise<string | undefined>;
  livePreview(roomId: string, userId: string): Promise<{
    sessionId: string | null; inside: boolean; insideCount: number; online: number; state: RoomState;
    phase: RoomPhase | null; timer: PomodoroState | null; serverTime: number;
  }>;
  liveRooms(tx?: Database): Promise<LiveRooms>;
  watching(roomId: string, userId: string): boolean;
};
// A room whose host deleted their account has none.
const nameHost = (hostId: string | null, profile?: { displayName: string | null }) =>
  hostId ? profile?.displayName ?? null : 'Deleted user';
function bannedError() {
  return new AppError('BANNED', 'You are banned from this room.', 403);
}
export function roomClosedError() {
  return new AppError('ROOM_CLOSED');
}
export function entryError(denial: ErrorCode) {
  if (denial === 'BANNED') return bannedError();
  if (denial === 'INVITE_INVALID') return new AppError(denial, 'This invite is no longer valid.', 403);
  if (denial === 'INVITE_REQUIRED')
    return new AppError(denial, 'You need an invite to join this room.', 403);
  if (denial === 'ROOM_FULL') return new AppError(denial, 'This room is full.', 409);
  if (denial === 'NOT_A_MEMBER') return new AppError(denial, undefined, 403);
  return new AppError(denial);
}
type RoomInput = {
  visibility?: 'public' | 'private';
  maxCapacity?: number;
  title?: string;
  description?: string;
  topic?: string;
  roomType?: string;
  difficultyLevel?: string;
  userDisplayName?: string;
  userUsername?: string;
};

function makeSlug(title: string) {
  const base =
    String(title || 'room')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'room';

  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

function mapRoom(row: RoomRow) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description,
    roomType: row.room_type,
    difficultyLevel: row.difficulty_level,
    visibility: row.visibility,
    maxCapacity: row.max_capacity,
    status: row.status,
    hostUserId: row.host_user_id,
    hostName: row.host_name,
    topic: row.topic_name,
    state: row.state ?? 'open',
    participantCount: Number(row.participant_count || 0),
    joinedAt: row.joined_at,
    lastJoinedAt: row.last_joined_at,
    coverImageUrl: row.cover_image_url,
    activeSessionId: row.active_session_id,
    createdAt: row.created_at,
  };
}

export type RoomView = ReturnType<typeof mapRoom>;
export function createRoomService({
  repo,
  hasPass,
  identity,
  sessions,
  announceClosed,
  groups,
}: {
  repo: RoomRepository;
  groups: Pick<Groups, 'members' | 'isMember' | 'lock' | 'group' | 'requireMember' | 'placesFor'>;
  hasPass?: (userId: string, roomId: string, tx?: Database) => Promise<boolean>;
  identity: Pick<Identity, 'checkEntryAccount' | 'requireAccount' | 'publicProfiles' | 'topicIds'>;
  sessions: RoomSessions;
  announceClosed: (roomId: string, userId: string | null, closed: ClosedStays) => void;
}) {
  /** Rooms as lists show them, with who is host and what is going on inside. */
  async function listed(rows: RoomRow[], live: Awaited<ReturnType<RoomSessions['liveRooms']>>) {
    const profiles = await identity.publicProfiles(rows.map((row) => row.host_user_id));
    return (row: RoomRow) => {
      const session = live.get(row.id);
      return mapRoom({
        ...row,
        host_name: nameHost(row.host_user_id, profiles.get(row.host_user_id)),
        state: session?.state,
        participant_count: session?.online ?? 0,
        active_session_id: session?.sessionId ?? null,
      });
    };
  }
  async function getRoomLobby(userId: string, query: RoomsQuery = { page: 1 }) {
    const live = await sessions.liveRooms();
    const preferred = query.sort === 'for_you' ? await identity.topicIds(userId) : [];
    const visible = (await repo.publicRooms(live, query, preferred)).rows;
    const history = (await repo.history(userId)).rows;
    const all = [...visible, ...history];
    const hydrate = await listed(all, live);
    return {
      ok: true,
      publicRooms: visible.slice(0, 12).map(hydrate),
      hasMore: visible.length > 12,
      history: history.map(hydrate),
    };
  }
  async function entrant(client: ReturnType<RoomRepository['within']>, room: RoomRow | undefined,
    userId: string, code?: string, tx?: Database) {
    const isGroupMember = !!room?.group_id && await groups.isMember(room.group_id, userId, tx);
    const memberStatus = room ? (await client.membership(room.id, userId)).rows[0]?.member_status : undefined;
    let invite: 'none' | 'valid' | 'invalid' = 'none';
    if (code !== undefined && room && room.visibility !== 'public' &&
        !policy.isHost(room, userId) && memberStatus !== 'active' && !isGroupMember) {
      invite = /^[\w-]{22}$/.test(code) && (await client.validInvite(room.id, code)).rowCount
        ? 'valid' : 'invalid';
    }
    return { userId, memberStatus, invite, isGroupMember };
  }
  async function decideEntry(room: RoomRow | undefined, who: Parameters<typeof policy.canEnter>[1], tx?: Database) {
    const denial = policy.canEnter(room, who);
    if (room && who.silent && (denial === 'BANNED' || denial === 'INVITE_REQUIRED' || denial === 'INVITE_INVALID')
        && await hasPass?.(who.userId,room.id,tx))
      return { denial: policy.canEnter(room,{...who,hasPass:true}), passViewer: true };
    return { denial, passViewer: false };
  }
  async function checkEntry(userId: string, roomId: string, tx: Database, code?: string, silent = false) {
    const client = repo.within(tx);
    await identity.checkEntryAccount(userId, tx);
    await client.lockForEntry(roomId);
    const room = (await client.preview(roomId)).rows[0];
    const who = await entrant(client, room, userId, code, tx);
    const places = silent ? { inside: false, insideCount: 0 } : await sessions.places(roomId, userId, tx);
    const { denial } = await decideEntry(room, { ...who, ...places, silent }, tx);
    if (denial) throw entryError(denial);
    return { room, memberStatus: who.memberStatus };
  }
  async function admitMember(userId: string, roomId: string, tx: Database, code?: string, silent = false) {
    const { room } = await checkEntry(userId, roomId, tx, code, silent);
    const role = policy.isHost(room, userId) ? 'host' : 'member';
    if (!silent) await repo.within(tx).upsertMember(roomId, userId, role);
    const host = (await identity.publicProfiles([room.host_user_id], tx)).get(room.host_user_id);
    return mapRoom({ ...room, host_name: nameHost(room.host_user_id, host) });
  }
  async function silentAccess(roomId: string, userId: string, code?: string) {
    const room = (await repo.findRoom(roomId)).rows[0];
    const who = await entrant(repo, room, userId, code);
    return decideEntry(room, { ...who, silent: true, inside: false, insideCount: 0 });
  }
  async function authorize(
    client: ReturnType<RoomRepository['within']>,
    roomId: string,
    userId: string,
    command: Parameters<typeof policy.canManage>[2] = 'access',
    target?: string,
  ) {
    const room = (await client.lockForEntry(roomId)).rows[0];
    const caller = (await client.membership(roomId, userId)).rows[0];
    const denial = policy.canManage(room, {
      userId, role: caller?.role, memberStatus: caller?.member_status,
    }, command, target);
    checkManagement(denial);
  }

  function createInvite(userId: string, roomId: string) {
    return repo.transaction(async (client) => {
      await authorize(client, roomId, userId);
      const code = crypto.randomBytes(16).toString('base64url');
      const invite = (await client.insertInvite(roomId, userId, code)).rows[0];
      if (!invite) throw new AppError('INTERNAL');
      return { ok: true, invite };
    });
  }

  function revokeInvite(userId: string, inviteId: string) {
    return repo.transaction(async (client) => {
      const invite = (await client.inviteRoom(inviteId)).rows[0];
      if (!invite) throw new AppError('INVITE_NOT_FOUND', 'Invite not found.', 404);
      await authorize(client, invite.room_id, userId);
      await client.revokeInvite(inviteId);
      return { ok: true };
    });
  }

  function getAccess(userId: string, roomId: string) {
    return repo.transaction(async (client, tx) => {
      await authorize(client, roomId, userId);
      const members = (await client.managedMembers(roomId)).rows;
      const profiles = await identity.publicProfiles(members.map((m) => m.user_id), tx);
      const people = (status: string) => members
        .filter((m) => m.member_status === status)
        .map(({ user_id }) => {
          const { username, displayName, avatarUrl } = profiles.get(user_id)!;
          return { userId: user_id, username, displayName, avatarUrl };
        });
      const invites = (await client.liveInvites(roomId)).rows;
      return { ok: true, invites, moderators: people('active'), banned: people('banned') };
    });
  }

  async function changeMember(caller: string, roomId: string, userId: string, body: MemberCommand) {
    const command = 'role' in body ? 'role' : body.action;
    const removal = command === 'kick' || command === 'ban';
    const { member, closed, changed } = await repo.transaction(async (client, tx) => {
      await authorize(client, roomId, caller, command, userId);
      const target = (await client.membership(roomId, userId)).rows[0];
      if (!target || ((command === 'role' || command === 'kick') && target.member_status !== 'active'))
        throw new AppError('MEMBER_NOT_FOUND', 'This user is not a member of the room.', 404);

      let { role, member_status: status } = target;
      if ('role' in body) role = body.role;
      else if (removal) {
        role = 'member';
        status = command === 'kick' ? 'left' : 'banned';
      } else if (status === 'banned') status = 'left';

      if (target.role !== role || target.member_status !== status)
        await client.updateMember(roomId, userId, role, status);
      const closed = removal ? await sessions.closeAttendance(roomId, userId, tx) : undefined;
      return { member: { userId, role, status }, closed, changed: target.role !== role };
    });
    if (closed) sessions.removeSockets(roomId, userId, command === 'kick' ? 'kicked' : 'banned', closed);
    else if (changed) await sessions.memberChanged(roomId, userId);
    return { ok: true, member };
  }

  async function createRoom(
    userId: string,
    {
      title,
      description,
      topic,
      visibility = 'public',
      maxCapacity = defaultCapacity,
      roomType = 'focus',
      difficultyLevel = 'intermediate',
      userDisplayName,
      userUsername,
    }: RoomInput,
  ) {
    if (!title) {
      throw new AppError('INVALID_INPUT', 'Room title is required.');
    }

    return repo.transaction(async (client, tx) => {
      await identity.checkEntryAccount(userId, tx);
      const roomInsert = await client.insertRoom(
        userId,
        title.trim(),
        makeSlug(title),
        description || null,
        roomType,
        difficultyLevel,
        visibility,
        maxCapacity,
      );

      const room = roomInsert.rows[0];

      await client.upsertMember(room.id, userId, 'host');

      let topicRow = null;

      if (topic?.trim()) {
        const topicSlug = topic
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');

        topicRow = (await client.topicByName(topic.trim())).rows[0]
          ?? (await client.upsertTopic(topicSlug, topic.trim(), visibility === 'public')).rows[0];

        await client.linkTopic(room.id, topicRow.id);
      }

      const sessionId = await sessions.startSession(
        { id: room.id, title: room.title, roomType, hostUserId: userId },
        tx,
      );
      return {
        ok: true,
        room: {
          ...mapRoom({
            ...room,
            host_name: userDisplayName || userUsername,
            topic_name: topicRow?.name || null,
            participant_count: 1,
            active_session_id: sessionId,
          }),
        },
      };
    });
  }

  async function archiveRoom(client: ReturnType<RoomRepository['within']>, roomId: string, tx: Database) {
    await client.archive(roomId);
    return sessions.endSessions(roomId, tx);
  }

  async function showGroupRoom(userId: string, groupId: string) {
    await groups.requireMember(groupId, userId);
    const row = (await repo.groupRoom(groupId)).rows[0];
    return { ok: true, room: row ? (await listed([row], await sessions.liveRooms()))(row) : null };
  }

  async function openGroupRoom(userId: string, groupId: string) {
    // The group lock makes two calls take turns, and holds the name and owner still.
    const { row, created } = await repo.transaction(async (client, tx) => {
      const group = await groups.lock(groupId, tx);
      await groups.requireMember(groupId, userId, tx);
      const existing = (await client.groupRoom(groupId)).rows[0];
      if (existing) return { row: existing, created: false };
      const inserted = await client.insertRoom(
        group.ownerUserId, group.name, makeSlug(group.name), null, 'focus', 'intermediate', 'private', 12, groupId,
      );
      return { row: inserted.rows[0], created: true };
    });
    return { created, room: (await listed([row], await sessions.liveRooms()))(row) };
  }

  const groupRoom: GroupRoom = {
    async memberLeft(groupId, userId, tx) {
      const client = repo.within(tx);
      const room = (await client.lockGroupRoom(groupId)).rows[0];
      if (!room) return () => {};
      await client.leaveMember(room.id, userId);
      const closed = await sessions.closeAttendance(room.id, userId, tx);
      return () => sessions.removeSockets(room.id, userId, 'left_group', closed);
    },
    async sync({ id, name, ownerUserId }, tx) {
      const client = repo.within(tx);
      const room = (await client.lockGroupRoom(id)).rows[0];
      if (!room) return () => {};
      await client.retitle(room.id, name);
      if (room.host_user_id === ownerUserId) return () => {};
      await client.passOn(room.id, ownerUserId);
      return async () => {
        await sessions.memberChanged(room.id, room.host_user_id);
        await sessions.memberChanged(room.id, ownerUserId);
      };
    },
    async close(groupId, tx) {
      const client = repo.within(tx);
      const room = (await client.lockGroupRoom(groupId)).rows[0];
      if (!room) return () => {};
      const closed = await archiveRoom(client, room.id, tx);
      return () => announceClosed(room.id, room.host_user_id, closed);
    },
  };

  async function close(userId: string | null, roomId: string, tx: Database) {
    const client = repo.within(tx);
    await client.lockForEntry(roomId);
    const room = (await client.findRoom(roomId)).rows[0];
    if (!room) throw new AppError('ROOM_NOT_FOUND');
    if (userId && !policy.isHost(room, userId))
      throw new AppError('NOT_HOST', 'Only the room creator can close this room.');
    if (!userId && !policy.isOpen(room)) throw roomClosedError();
    const closed = await archiveRoom(client, roomId, tx);
    return () => announceClosed(roomId, userId, closed);
  }

  async function closeRoom(userId: string, roomId: string) {
    const announce = await repo.transaction((_, tx) => close(userId, roomId, tx));
    announce();
    return { ok: true, roomId, message: 'Room closed successfully.' };
  }

  async function allRooms(query: import('@nexus/contracts').AdminRoomsQuery, tx: Database) {
    const { rows } = await repo.within(tx).allRooms(query);
    const profiles = await identity.publicProfiles(rows.map(row => row.host_user_id), tx);
    const live = await sessions.liveRooms(tx);
    return { rooms: rows.slice(0,20).map(row => {
      const session = live.get(row.id);
      return mapRoom({ ...row, host_name: nameHost(row.host_user_id, profiles.get(row.host_user_id)),
        state: session?.state, participant_count: session?.online ?? 0, active_session_id: session?.sessionId ?? null });
    }), hasMore: rows.length > 20 };
  }
  async function access(room: RoomRow, userId: string, code?: string, preview = false) {
    const who = await entrant(repo, room, userId, code);
    const live = await sessions.livePreview(room.id, userId);
    const facts = { ...who, inside: live.inside, insideCount: live.insideCount };
    const decision = (code: ErrorCode | null) => ({ allowed: code === null, code });
    const join = decision(policy.canEnter(room, { ...facts, silent: false }));
    const silent = preview ? decision((await decideEntry(room, { ...facts, silent: true })).denial) : join;
    return { live, join, silent };
  }

  async function preview(userId: string, key: string, code?: string) {
    const room = (await repo.preview(key)).rows[0];
    if (!room) throw new AppError('ROOM_NOT_FOUND');
    const { live, join, silent } = await access(room, userId, code, true);
    const result = { ok: true, roomId: room.id, join, silent };
    if (!silent.allowed) return { ...result, preview: null };
    const host = (await identity.publicProfiles([room.host_user_id])).get(room.host_user_id);
    return { ...result, preview: {
      slug: room.slug, title: room.title, description: room.description, topic: room.topic_name,
      difficultyLevel: room.difficulty_level, roomType: room.room_type, visibility: room.visibility,
      hostName: nameHost(room.host_user_id, host), maxCapacity: room.max_capacity, participantCount: live.online,
      state: live.state, phase: live.phase, timer: live.timer, serverTime: live.serverTime,
    } };
  }

  async function getLastSession(userId: string) {
    const result = await repo.lastSession(userId);

    if (result.rowCount === 0) {
      return { ok: true, room: null };
    }

    const row = result.rows[0];
    const profiles = await identity.publicProfiles([row.host_user_id]);
    const { live, join } = await access(row, userId);
    return {
      ok: true,
      room: {
        id: row.id,
        title: row.title,
        slug: row.slug,
        description: row.description,
        roomType: row.room_type,
        status: row.status,
        lastJoinedAt: row.last_joined_at,
        hostName: nameHost(row.host_user_id, profiles.get(row.host_user_id)),
        topic: row.topic_name,
        activeSessionId: live.sessionId, state: live.state, participantCount: live.online, join,
      },
    };
  }

  async function primaryTopics(ids: string[], tx?: Database) {
    const rows = ids.length ? (await (tx ? repo.within(tx) : repo).primaryTopics(ids)).rows : [];
    return new Map(rows.map(row => [row.room_id, row.topic_id]));
  }
  async function roomTitles(ids: string[], tx?: Database) {
    const rows = ids.length ? (await (tx ? repo.within(tx) : repo).titles([...new Set(ids)])).rows : [];
    return new Map(rows.map((row) => [row.id, row.title]));
  }
  async function topicsByIds(ids: string[], activeOnly = false, tx?: Database) {
    const rows = ids.length ? (await (tx ? repo.within(tx) : repo).topics([...new Set(ids)], activeOnly)).rows : [];
    return new Map(rows.map(({ id, ...topic }) => [id, topic]));
  }
  async function countJoinedRooms(userId: string, tx?: Database) {
    return Number((await (tx ? repo.within(tx) : repo).roomCount(userId)).rows[0].count);
  }
  return {
    createInvite,
    revokeInvite,
    getAccess,
    changeMember,
    getRoomLobby,
    createRoom,
    closeRoom, allRooms, closeByAdmin: (id: string, tx: Database) => close(null, id, tx),
    preview, getLastSession,
    showGroupRoom, openGroupRoom, groupRoom,
    async mentionable(roomId: string, ids: string[], tx: Database) {
      const client = repo.within(tx);
      const groupId = (await client.groupOfRoom(roomId)).rows[0]?.group_id;
      const allowed = new Set(groupId ? (await groups.members(groupId,tx)).map(m => m.userId) : []);
      for (const row of (await client.mentionCandidates(roomId,ids)).rows) {
        if (row.member_status === 'banned') allowed.delete(row.user_id);
        if (row.member_status === 'active') allowed.add(row.user_id);
      }
      return ids.filter(id => allowed.has(id));
    },
    async groupIdOf(roomId: string, tx?: Database) {
      return (await (tx ? repo.within(tx) : repo).groupOfRoom(roomId)).rows[0]?.group_id ?? null;
    },
    async groupRoomIds(groupId: string) {
      return (await repo.groupRoomIds(groupId)).rows.map(({ id }) => id);
    },
    admitMember,
    roomTitles,
    primaryTopics,
    topicsByIds,
    countJoinedRooms,
    async touchMember(roomId: string, userId: string) {
      await repo.touchMember(roomId, userId);
    },
    async isChill(roomId: string, tx?: Database) {
      return (await (tx ? repo.within(tx) : repo).findRoom(roomId)).rows[0]?.room_type === 'chill';
    },
    async isBanned(roomId: string, userId: string) {
      return (await repo.membership(roomId, userId)).rows[0]?.member_status === 'banned';
    },
    async isHost(roomId: string, userId: string) {
      return policy.isHost((await repo.findRoom(roomId)).rows[0], userId);
    },
    async entrySlug(id: string, tx: Database) {
      const client = repo.within(tx);
      await client.lockForEntry(id);
      const room = (await client.findRoom(id)).rows[0];
      if (!room) throw new AppError('ROOM_NOT_FOUND');
      if (!policy.isOpen(room)) throw roomClosedError();
      return room.slug;
    },
    // Without `withPass`, an admin's pass of 055b opens nothing.
    async readAccess(roomId: string, userId: string, code?: string, withPass = true) {
      const { denial, passViewer } = await silentAccess(roomId,userId,code);
      return !withPass && passViewer ? 'INVITE_REQUIRED' : denial;
    },
    async recheckSocketMember(roomId: string, userId: string, lurk = false, code?: string): Promise<boolean | void> {
      await identity.checkEntryAccount(userId);
      if (lurk) {
        const { denial, passViewer } = await silentAccess(roomId, userId, code);
        if (denial) throw entryError(denial);
        return passViewer;
      }
      const access = (await repo.socketAccess(roomId, userId)).rows[0];
      if (!policy.isOpen(access)) throw roomClosedError();
      if (access.member_status === 'banned')
        throw bannedError();
      if (access.member_status !== 'active') throw new AppError('NOT_A_MEMBER');
    },
    async lockRoom(roomId: string, tx: Database) {
      await repo.within(tx).lockForEntry(roomId);
    },
    async memberRoles(roomIds: string[], tx?: Database) {
      const result = new Map<string, Map<string, 'host' | 'moderator' | 'member'>>();
      for (const id of roomIds) result.set(id, new Map());
      for (const row of (await (tx ? repo.within(tx) : repo).roles(roomIds)).rows)
        result.get(row.room_id)!.set(row.user_id, row.role);
      return result;
    },
    async requireSocketMember(roomId: string, userId: string, tx: Database, lurk = false, code?: string) {
      const { memberStatus, room } = await checkEntry(userId, roomId, tx, lurk ? code : undefined, lurk);
      if (!lurk && memberStatus !== 'active') throw new AppError('NOT_A_MEMBER');
      return room;
    },
    async publicRoomIds(tx?: Database) {
      // shortcut: loads all public room ids, revisit at thousands of rooms
      return (await (tx ? repo.within(tx) : repo).publicRoomIds()).rows.map(({ id }) => id);
    },
  };
}
export type RoomService = ReturnType<typeof createRoomService>;

export function checkManagement(denial: ReturnType<typeof policy.canManage>) {
  if (denial === 'NOT_HOST') throw new AppError(denial, 'Only the host can change roles.');
  if (denial === 'NOT_MODERATOR')
    throw new AppError(denial, 'Only the host or a moderator can do this.', 403);
  if (denial === 'INVALID_TARGET')
    throw new AppError(denial, 'You cannot do this to the host or to yourself.', 403);
  if (denial) throw new AppError(denial);
}
