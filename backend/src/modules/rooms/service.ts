import { AppError } from '../../platform/appError.ts';
import type { RoomRepository, RoomRow } from './repository.ts';
import type { Database } from '../../platform/db.ts';
import type { Identity } from '../identity/index.ts';
import * as policy from './policy.ts';
import crypto from 'node:crypto';
const defaultCapacity = 10;
export type RoomSessions = {
  places(roomId: string, userId: string, tx: Database): Promise<{ insideCount: number; inside: boolean }>;
  startSession(
    room: { id: string; title: string; roomType: string; hostUserId: string },
    tx: Database,
  ): Promise<string>;
  endSessions(roomId: string, tx: Database): Promise<void>;
  busyRoomIds(): Promise<string[]>;
  liveSessions(ids: string[]): Promise<Map<string, { sessionId: string; participantCount: number }>>;
};
export function roomClosedError() {
  return new AppError('ROOM_CLOSED');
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
    maxCapacity: row.max_capacity ?? defaultCapacity,
    status: row.status,
    hostUserId: row.host_user_id,
    hostName: row.host_name,
    topic: row.topic_name,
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
  identity,
  sessions,
  announceClosed,
}: {
  repo: RoomRepository;
  identity: Pick<Identity, 'publicProfiles'>;
  sessions: RoomSessions;
  announceClosed: (roomId: string, userId: string) => void;
}) {
  async function getRoomLobby(userId: string) {
    const visible = (await repo.publicRooms(await sessions.busyRoomIds())).rows;
    const history = (await repo.history(userId)).rows;
    const all = [...visible, ...history];
    const live = await sessions.liveSessions(all.map((row) => row.id));
    const profiles = await identity.publicProfiles(all.map((row) => row.host_user_id));
    function hydrate(row: RoomRow) {
      const session = live.get(row.id);
      return mapRoom({
        ...row,
        host_name: profiles.get(row.host_user_id)?.displayName ?? null,
        participant_count: session?.participantCount ?? 0,
        active_session_id: session?.sessionId ?? null,
      });
    }
    return {
      ok: true,
      publicRooms: visible
        .map(hydrate)
        .sort((a, b) => b.participantCount - a.participantCount)
        .slice(0, 12),
      history: history.map(hydrate),
    };
  }
  async function checkEntry(userId: string, roomId: string, tx: Database) {
    const client = repo.within(tx);
    const room = (await client.lockForEntry(roomId)).rows[0];
    const memberStatus = (await client.membership(roomId, userId)).rows[0]?.member_status;
    const places = await sessions.places(roomId, userId, tx);
    const denial = policy.canEnter(room, { userId, memberStatus, ...places });
    if (denial === 'BANNED') throw new AppError(denial, 'You are banned from this room.', 403);
    if (denial === 'INVITE_REQUIRED')
      throw new AppError(denial, 'You need an invite to join this room.', 403);
    if (denial === 'ROOM_FULL') throw new AppError(denial, 'This room is full.', 409);
    if (denial) throw new AppError(denial);
    return { room, memberStatus };
  }
  async function admitMember(userId: string, roomId: string, tx: Database) {
    const { room } = await checkEntry(userId, roomId, tx);
    const role = policy.isHost(room, userId) ? 'host' : 'member';
    await repo.within(tx).upsertMember(roomId, userId, role);
    const host = (await identity.publicProfiles([room.host_user_id], tx)).get(room.host_user_id);
    return mapRoom({ ...room, host_name: host?.displayName ?? null });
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

        const topicResult = await client.upsertTopic(topicSlug, topic.trim(), visibility === 'public');

        topicRow = topicResult.rows[0];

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

  async function closeRoom(userId: string, roomId: string) {
    await repo.transaction(async (client, tx) => {
      const roomResult = await client.findRoom(roomId);
      const room = roomResult.rows[0] || null;

      if (!room) {
        throw new AppError('ROOM_NOT_FOUND');
      }

      if (!policy.isHost(room, userId)) {
        throw new AppError('NOT_HOST', 'Only the room creator can close this room.');
      }

      await client.archive(roomId);

      await sessions.endSessions(roomId, tx);
    });
    announceClosed(roomId, userId);
    return { ok: true, roomId, message: 'Room closed successfully.' };
  }
  async function getLastSession(userId: string) {
    const result = await repo.lastSession(userId);

    if (result.rowCount === 0) {
      return { ok: true, room: null };
    }

    const row = result.rows[0];
    const profiles = await identity.publicProfiles([row.host_user_id]);
    const live = await sessions.liveSessions([row.id]);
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
        hostName: profiles.get(row.host_user_id)?.displayName ?? null,
        topic: row.topic_name,
        activeSessionId: live.get(row.id)?.sessionId ?? null,
      },
    };
  }

  async function roomTitles(ids: string[]) {
    const rows = ids.length ? (await repo.titles([...new Set(ids)])).rows : [];
    return new Map(rows.map((row) => [row.id, row.title]));
  }
  async function topicsByIds(ids: string[]) {
    const rows = ids.length ? (await repo.topics([...new Set(ids)])).rows : [];
    return new Map(rows.map(({ id, ...topic }) => [id, topic]));
  }
  async function countJoinedRooms(userId: string, tx?: Database) {
    return Number((await (tx ? repo.within(tx) : repo).roomCount(userId)).rows[0].count);
  }
  return {
    getRoomLobby,
    createRoom,
    closeRoom,
    getLastSession,
    admitMember,
    roomTitles,
    topicsByIds,
    countJoinedRooms,
    async touchMember(roomId: string, userId: string) {
      await repo.touchMember(roomId, userId);
    },
    async isHost(roomId: string, userId: string) {
      return policy.isHost((await repo.findRoom(roomId)).rows[0], userId);
    },
    async requireSocketMember(roomId: string, userId: string, tx: Database) {
      const { memberStatus } = await checkEntry(userId, roomId, tx);
      if (memberStatus !== 'active') throw new AppError('NOT_A_MEMBER');
    },
    async publicRoomIds() {
      // shortcut: loads all public room ids, revisit at thousands of rooms
      return (await repo.publicRoomIds()).rows.map(({ id }) => id);
    },
  };
}
export type RoomService = ReturnType<typeof createRoomService>;
