import { AppError } from '../../platform/appError.ts';
import type { RoomRepository, RoomRow } from './repository.ts';
import type { Database } from '../../platform/db.ts';
import { HttpError } from '../../platform/httpError.ts';
import type { Identity } from '../identity/index.ts';
import * as policy from './policy.ts';
import crypto from 'node:crypto';
export type RoomSessions = {
  startSession(
    room: { id: string; title: string; roomType: string; hostUserId: string },
    tx: Database,
  ): Promise<string>;
  endSessions(roomId: string, tx: Database): Promise<void>;
  busyRoomIds(): Promise<string[]>;
  liveSessions(ids: string[]): Promise<Map<string, { sessionId: string; participantCount: number }>>;
};
export function roomClosedError() {
  return new HttpError('This room is closed.', 409);
}
type RoomInput = {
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
  async function admitMember(userId: string, roomId: string, tx: Database) {
    const client = repo.within(tx);
    const room = (await client.roomDetails(roomId)).rows[0];
    if (!room) throw new HttpError('Room not found.', 404);
    if (!policy.isOpen(room)) throw roomClosedError();
    await client.upsertMember(roomId, userId, 'member');
    const host = (await identity.publicProfiles([room.host_user_id], tx)).get(room.host_user_id);
    return mapRoom({ ...room, host_name: host?.displayName ?? null });
  }
  async function createRoom(
    userId: string,
    {
      title,
      description,
      topic,
      roomType = 'focus',
      difficultyLevel = 'intermediate',
      userDisplayName,
      userUsername,
    }: RoomInput,
  ) {
    if (!title) {
      throw new HttpError('Room title is required.', 400);
    }

    return repo.transaction(async (client, tx) => {
      const roomInsert = await client.insertRoom(
        userId,
        title.trim(),
        makeSlug(title),
        description || null,
        roomType,
        difficultyLevel,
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

        const topicResult = await client.upsertTopic(topicSlug, topic.trim());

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
        throw new HttpError('Room not found.', 404);
      }

      if (!policy.isHost(room, userId)) {
        throw new HttpError('Only the room creator can close this room.', 403);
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
    async socketRoom(roomId: string, userId: string) {
      const room = (await repo.socketRoom(roomId, userId)).rows[0];
      const denial = policy.canJoin(room?.status, room?.member_status);
      if (denial) throw new AppError(denial);
      const session = (await sessions.liveSessions([room.id])).get(room.id);
      if (!session) throw new AppError('ROOM_CLOSED');
      return { roomId: room.id, sessionId: session.sessionId };
    },
    async publicRoomIds() {
      // shortcut: loads all public room ids, revisit at thousands of rooms
      return (await repo.publicRoomIds()).rows.map(({ id }) => id);
    },
  };
}
export type RoomService = ReturnType<typeof createRoomService>;
