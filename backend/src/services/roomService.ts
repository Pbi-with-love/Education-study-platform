import type { RoomRepository } from '../repositories/roomRepository.ts';
import { HttpError } from '../lib/httpError.ts';
import crypto from 'node:crypto';
import type { RoomRow } from '../repositories/roomRepository.ts';
type RoomInput = {
  title?: string;
  description?: string;
  topic?: string;
  roomType?: string;
  difficultyLevel?: string;
  userDisplayName?: string;
  userUsername?: string;
};

export function createRoomService({ repo }: { repo: RoomRepository }) {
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

  async function upsertRoomMember(
    client: Omit<RoomRepository, 'transaction'>,
    { roomId, userId, role = 'member' }: { roomId: string; userId: string; role?: string },
  ) {
    const existingMemberResult = await client.member(roomId, userId);

    if (existingMemberResult.rows.length > 0) {
      await client.updateMember(roomId, userId, role);
      return;
    }

    await client.insertMember(roomId, userId, role);
  }

  async function getRoomLobby(userId: string) {
    const publicRoomsResult = await repo.publicRooms();

    const historyResult = await repo.history(userId);

    return {
      ok: true,
      publicRooms: publicRoomsResult.rows.map(mapRoom),
      history: historyResult.rows.map(mapRoom),
    };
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

    return repo.transaction(async (client) => {
      const roomInsert = await client.insertRoom(
        userId,
        title.trim(),
        makeSlug(title),
        description || null,
        roomType,
        difficultyLevel,
      );

      const room = roomInsert.rows[0];

      await upsertRoomMember(client, {
        roomId: room.id,
        userId,
        role: 'host',
      });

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

      const sessionResult = await client.startSession(
        room.id,
        userId,
        `${title.trim()} Live Session`,
        roomType === 'discussion' ? 'discussion' : 'focus',
      );

      const sessionId = sessionResult.rows[0].id;

      await client.insertHost(sessionId, userId);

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

  async function joinRoomById(userId: string, roomId: string) {
    return repo.transaction(async (client) => {
      const roomResult = await client.roomDetails(roomId);

      const room = roomResult.rows[0];

      if (!room) {
        throw new HttpError('Room not found.', 404);
      }
      if (room.status !== 'active') {
        throw new HttpError('This room is closed.', 409);
      }

      await upsertRoomMember(client, {
        roomId,
        userId,
        role: 'member',
      });

      let activeSessionResult = await client.activeSession(roomId);

      if (activeSessionResult.rowCount === 0) {
        activeSessionResult = await client.openSession(roomId, userId, `${room.title} Live Session`);
      }

      const sessionId = activeSessionResult.rows[0].id;

      const activeParticipantResult = await client.activeParticipant(sessionId, userId);

      if (activeParticipantResult.rowCount === 0) {
        await client.insertViewer(sessionId, userId);
      }

      const messagesResult = await client.messages(roomId);

      let unlockedAchievement = null;
      try {
        const roomCountResult = await client.roomCount(userId);
        const roomCount = Number(roomCountResult.rows[0].count);

        const MILESTONES = [
          {
            count: 1,
            code: 'first_room',
            name: 'First Step',
            description: 'Joined your first study room',
            rarity: 'common',
          },
          {
            count: 5,
            code: 'five_rooms',
            name: 'Regular',
            description: 'Joined 5 different study rooms',
            rarity: 'common',
          },
          {
            count: 10,
            code: 'ten_rooms',
            name: 'Dedicated Learner',
            description: 'Joined 10 different study rooms',
            rarity: 'rare',
          },
          {
            count: 25,
            code: 'twenty_five_rooms',
            name: 'Study Veteran',
            description: 'Joined 25 different study rooms',
            rarity: 'epic',
          },
        ];

        const milestone = MILESTONES.find((m) => m.count === roomCount);
        if (milestone) {
          const achResult = await client.upsertAchievement(
            milestone.code,
            milestone.name,
            milestone.description,
            milestone.rarity,
            milestone.count,
          );
          const achievementId = achResult.rows[0].id;
          const inserted = await client.award(userId, achievementId);
          if (inserted.rows.length > 0) {
            unlockedAchievement = {
              name: milestone.name,
              description: milestone.description,
              code: milestone.code,
              rarity: milestone.rarity,
            };
          }
        }
      } catch (_) {
        // Achievement errors are non-fatal
      }

      return {
        ok: true,
        room: mapRoom({
          ...room,
          participant_count: 0,
          active_session_id: sessionId,
        }),
        sessionId,
        unlockedAchievement,
        messages: messagesResult.rows.reverse().map((message) => ({
          id: message.id,
          body: message.body,
          messageType: message.message_type,
          createdAt: message.created_at,
          senderUserId: message.sender_user_id,
          senderName: message.display_name || message.username || 'Unknown',
          senderAvatarUrl:
            message.avatar_url ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${message.sender_user_id || 'user'}`,
        })),
      };
    });
  }

  async function leaveRoomById(userId: string, roomId: string, sessionId: string) {
    await repo.leaveSession(sessionId, userId);

    await repo.touchMember(roomId, userId);

    return { ok: true, message: 'Left room successfully.' };
  }

  async function closeRoomById(userId: string, roomId: string) {
    return repo.transaction(async (client) => {
      const roomResult = await client.findRoom(roomId);
      const room = roomResult.rows[0] || null;

      if (!room) {
        throw new HttpError('Room not found.', 404);
      }

      if (room.host_user_id !== userId) {
        throw new HttpError('Only the room creator can close this room.', 403);
      }

      await client.archive(roomId);

      await client.endSessions(roomId);

      await client.leaveAll(roomId);

      return { ok: true, roomId, message: 'Room closed successfully.' };
    });
  }

  async function getKnowledgeFeed() {
    const result = await repo.knowledgeFeed();

    return {
      ok: true,
      feed: result.rows.map((r) => ({
        id: r.id,
        body: r.body,
        createdAt: r.created_at,
        messageType: r.message_type,
        roomId: r.room_id,
        roomTitle: r.room_title,
        senderName: r.sender_name || 'AI Assistant',
        reactionCount: Number(r.reaction_count || 0),
      })),
    };
  }

  return { getRoomLobby, createRoom, joinRoomById, leaveRoomById, closeRoomById, getKnowledgeFeed };
}
export type RoomService = ReturnType<typeof createRoomService>;
