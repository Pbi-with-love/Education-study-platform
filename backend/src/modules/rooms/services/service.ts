import type { ErrorCode, RoomsQuery } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { RoomRow } from '../repositories/repository.ts';
import type { Database } from '../../../platform/db.ts';
import * as policy from '../policies/policy.ts';
import { createEntry, roomClosedError } from './entry.ts';
import { createMembers } from './members.ts';
import { createGroupRooms } from './groupRooms.ts';
import { createListed, nameHost, makeSlug, mapRoom, type ClosedStays, type RoomDeps } from './view.ts';
export { entryError, roomClosedError, checkManagement } from './entry.ts';
export type { ClosedStays, RoomSessions, RoomView } from './view.ts';
const defaultCapacity = 10;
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
  requestId?: string;
};

export function createRoomService({
  repo,
  media,
  hasPass,
  identity,
  sessions,
  announceClosed,
  groups,
  created,
  banChanged,
}: RoomDeps) {
  const listed = createListed({ identity });
  const { entrant, decideEntry, admitMember, authorize, readAccess, recheckSocketMember,
    requireSocketMember } = createEntry({ repo, hasPass, identity, groups, sessions });
  const { createInvite, revokeInvite, getAccess, changeMember } = createMembers({ repo, identity, sessions, authorize, media, banChanged });
  const { archiveRoom, showGroupRoom, openGroupRoom, groupRoom } =
    createGroupRooms({ repo, sessions, groups, announceClosed, listed });
  async function getRoomLobby(userId: string, query: RoomsQuery = { page: 1 }) {
    const live = await sessions.liveRooms();
    const preferred = query.sort === 'for_you' ? await identity.topicIds(userId) : [];
    const visible = (await repo.publicRooms(userId, live, query, preferred)).rows;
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
      requestId,
    }: RoomInput,
  ) {
    if (!title) {
      throw new AppError('INVALID_INPUT', 'Room title is required.');
    }

    const input = JSON.stringify([title.trim(), description || null, topic?.trim() || null, visibility,
      maxCapacity, roomType, difficultyLevel]);
    let release: (() => void) | undefined;
    const departures: [string, ClosedStays][] = [];
    try {
      const result = await repo.transaction(async (client, tx) => {
        await identity.checkEntryAccount(userId, tx);
        const replay = await sessions.prepareCreate(userId, tx, requestId, input,
          (roomId, closed) => departures.push([roomId, closed]));
        if (replay) {
          const existing = (await client.preview(replay.roomId)).rows[0];
          return { ok: true, room: mapRoom({ ...existing, host_name: userDisplayName || userUsername,
            participant_count: 1, active_session_id: replay.sessionId }), entry: replay };
        }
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
        release = sessions.claim(userId, room.id, false);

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

        const entry = await sessions.startSession(
          { id: room.id, title: room.title, roomType, hostUserId: userId, capacity: maxCapacity },
          tx, requestId, input,
        );
        return {
          ok: true,
          entry,
          room: {
            ...mapRoom({
              ...room,
              host_name: userDisplayName || userUsername,
              topic_name: topicRow?.name || null,
              participant_count: 1,
              active_session_id: entry.sessionId,
            }),
          },
        };
      });
      for (const [roomId, closed] of departures) sessions.announce(roomId, closed);
      await created?.(result.room.id);
      return result;
    } finally {
      release?.();
    }
  }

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
    const facts = { ...who, inside: false, insideCount: 0 };
    const decision = (code: ErrorCode | null) => ({ allowed: code === null, code });
    const joinAccess = policy.canEnter(room, { ...facts, silent: false });
    const silentAccess = preview ? (await decideEntry(room, { ...facts, silent: true })).denial : joinAccess;
    const conflicts = await sessions.entryConflicts(room.id, userId, room.max_capacity);
    return { live, join: decision(joinAccess ?? conflicts.join), silent: decision(silentAccess ?? conflicts.silent),
      readAllowed: silentAccess === null };
  }

  async function preview(userId: string, key: string, code?: string) {
    const room = (await repo.preview(key)).rows[0];
    if (!room) throw new AppError('ROOM_NOT_FOUND');
    const { live, join, silent, readAllowed } = await access(room, userId, code, true);
    const result = { ok: true, roomId: room.id, join, silent };
    if (!readAllowed) return { ...result, preview: null };
    const host = (await identity.publicProfiles([room.host_user_id])).get(room.host_user_id);
    return { ...result, preview: {
      slug: room.slug, title: room.title, description: room.description, topic: room.topic_name,
      difficultyLevel: room.difficulty_level, roomType: room.room_type, visibility: room.visibility,
      previewEnabled: room.preview_enabled ?? true, hostName: nameHost(room.host_user_id, host), maxCapacity: room.max_capacity, participantCount: live.online,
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
    checkEntryAccount: identity.checkEntryAccount,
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
    readAccess,
    recheckSocketMember,
    requireSocketMember,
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
    async publicRoomIds(tx?: Database) {
      // shortcut: loads all public room ids, revisit at thousands of rooms
      return (await (tx ? repo.within(tx) : repo).publicRoomIds()).rows.map(({ id }) => id);
    },
  };
}
export type RoomService = ReturnType<typeof createRoomService>;
