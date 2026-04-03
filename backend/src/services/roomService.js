import crypto from 'node:crypto';
import { pool, query } from '../db.js';

export function makeSlug(title) {
  const base = String(title || 'room')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'room';

  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

export function mapRoom(row) {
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

async function upsertRoomMember(client, { roomId, userId, role = 'member' }) {
  const existingMemberResult = await client.query(
    `
      SELECT id
      FROM room_members
      WHERE room_id = $1
        AND user_id = $2
      LIMIT 1
    `,
    [roomId, userId],
  );

  if (existingMemberResult.rowCount > 0) {
    await client.query(
      `
        UPDATE room_members
        SET
          role = $3,
          member_status = 'active',
          last_joined_at = CURRENT_TIMESTAMP
        WHERE room_id = $1
          AND user_id = $2
      `,
      [roomId, userId, role],
    );
    return;
  }

  await client.query(
    `
      INSERT INTO room_members (
        room_id,
        user_id,
        role,
        member_status,
        joined_at,
        last_joined_at
      )
      VALUES ($1, $2, $3, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `,
    [roomId, userId, role],
  );
}

export async function getRoomLobby(userId) {
  const publicRoomsResult = await query(
    `
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.difficulty_level,
        sr.visibility,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        up.display_name AS host_name,
        t.name AS topic_name,
        rs.id AS active_session_id,
        COALESCE((
          SELECT COUNT(*)
          FROM session_participants sp
          WHERE sp.session_id = rs.id
            AND sp.left_at IS NULL
        ), 0) AS participant_count
      FROM study_rooms sr
      LEFT JOIN user_profiles up ON up.user_id = sr.host_user_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      LEFT JOIN LATERAL (
        SELECT id
        FROM room_sessions
        WHERE room_id = sr.id AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
      ) rs ON true
      WHERE sr.visibility = 'public'
        AND sr.status = 'active'
      ORDER BY participant_count DESC, sr.created_at DESC
      LIMIT 12
    `,
  );

  const historyResult = await query(
    `
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.difficulty_level,
        sr.visibility,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        rm.joined_at,
        rm.last_joined_at,
        up.display_name AS host_name,
        t.name AS topic_name,
        rs.id AS active_session_id,
        COALESCE((
          SELECT COUNT(*)
          FROM session_participants sp
          WHERE sp.session_id = rs.id
            AND sp.left_at IS NULL
        ), 0) AS participant_count
      FROM room_members rm
      JOIN study_rooms sr ON sr.id = rm.room_id
      LEFT JOIN user_profiles up ON up.user_id = sr.host_user_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      LEFT JOIN LATERAL (
        SELECT id
        FROM room_sessions
        WHERE room_id = sr.id AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
      ) rs ON true
      WHERE rm.user_id = $1
      ORDER BY rm.last_joined_at DESC
      LIMIT 8
    `,
    [userId],
  );

  return {
    ok: true,
    publicRooms: publicRoomsResult.rows.map(mapRoom),
    history: historyResult.rows.map(mapRoom),
  };
}

export async function createRoom(userId, { title, description, topic, roomType = 'focus', difficultyLevel = 'intermediate', userDisplayName, userUsername }) {
  if (!title) {
    const err = new Error('Room title is required.');
    err.status = 400;
    throw err;
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const roomInsert = await client.query(
      `
        INSERT INTO study_rooms (
          host_user_id,
          title,
          slug,
          description,
          room_type,
          difficulty_level,
          visibility,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'public', 'active')
        RETURNING *
      `,
      [
        userId,
        title.trim(),
        makeSlug(title),
        description || null,
        roomType,
        difficultyLevel,
      ],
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

      const topicResult = await client.query(
        `
          INSERT INTO topics (slug, name, category)
          VALUES ($1, $2, 'programming')
          ON CONFLICT (slug)
          DO UPDATE SET name = EXCLUDED.name
          RETURNING id, name
        `,
        [topicSlug, topic.trim()],
      );

      topicRow = topicResult.rows[0];

      await client.query(
        `
          INSERT INTO room_topics (room_id, topic_id, is_primary)
          VALUES ($1, $2, true)
          ON CONFLICT (room_id, topic_id)
          DO UPDATE SET is_primary = true
        `,
        [room.id, topicRow.id],
      );
    }

    const sessionResult = await client.query(
      `
        INSERT INTO room_sessions (
          room_id,
          started_by_user_id,
          title,
          session_mode,
          started_at,
          ai_summary_status
        )
        VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, 'none')
        RETURNING id
      `,
      [room.id, userId, `${title.trim()} Live Session`, roomType === 'discussion' ? 'discussion' : 'focus'],
    );

    const sessionId = sessionResult.rows[0].id;

    await client.query(
      `
        INSERT INTO session_participants (
          session_id,
          user_id,
          joined_at,
          participation_role
        )
        VALUES ($1, $2, CURRENT_TIMESTAMP, 'host')
      `,
      [sessionId, userId],
    );

    await client.query('COMMIT');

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
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function joinRoomById(userId, roomId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const roomResult = await client.query(
      `
        SELECT
          sr.*,
          up.display_name AS host_name,
          t.name AS topic_name
        FROM study_rooms sr
        LEFT JOIN user_profiles up ON up.user_id = sr.host_user_id
        LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
        LEFT JOIN topics t ON t.id = rt.topic_id
        WHERE sr.id = $1
        LIMIT 1
      `,
      [roomId],
    );

    const room = roomResult.rows[0];

    if (!room) {
      await client.query('ROLLBACK');
      const err = new Error('Room not found.');
      err.status = 404;
      throw err;
    }

    await upsertRoomMember(client, {
      roomId,
      userId,
      role: 'member',
    });

    let activeSessionResult = await client.query(
      `
        SELECT id
        FROM room_sessions
        WHERE room_id = $1
          AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
      `,
      [roomId],
    );

    if (activeSessionResult.rowCount === 0) {
      activeSessionResult = await client.query(
        `
          INSERT INTO room_sessions (
            room_id,
            started_by_user_id,
            title,
            session_mode,
            started_at,
            ai_summary_status
          )
          VALUES ($1, $2, $3, 'focus', CURRENT_TIMESTAMP, 'none')
          RETURNING id
        `,
        [roomId, userId, `${room.title} Live Session`],
      );
    }

    const sessionId = activeSessionResult.rows[0].id;

    const activeParticipantResult = await client.query(
      `
        SELECT id
        FROM session_participants
        WHERE session_id = $1
          AND user_id = $2
          AND left_at IS NULL
        LIMIT 1
      `,
      [sessionId, userId],
    );

    if (activeParticipantResult.rowCount === 0) {
      await client.query(
        `
          INSERT INTO session_participants (
            session_id,
            user_id,
            joined_at,
            participation_role
          )
          VALUES ($1, $2, CURRENT_TIMESTAMP, 'viewer')
        `,
        [sessionId, userId],
      );
    }

    const messagesResult = await client.query(
      `
        SELECT
          rm.id,
          rm.body,
          rm.message_type,
          rm.created_at,
          rm.sender_user_id,
          up.display_name,
          up.username,
          up.avatar_url
        FROM room_messages rm
        LEFT JOIN user_profiles up ON up.user_id = rm.sender_user_id
        WHERE rm.room_id = $1
          AND rm.deleted_at IS NULL
        ORDER BY rm.created_at DESC
        LIMIT 50
      `,
      [roomId],
    );

    let unlockedAchievement = null;
    try {
      const roomCountResult = await client.query(
        `SELECT COUNT(DISTINCT room_id) as count FROM room_members WHERE user_id = $1`,
        [userId],
      );
      const roomCount = Number(roomCountResult.rows[0].count);

      const MILESTONES = [
        { count: 1, code: 'first_room', name: 'First Step', description: 'Joined your first study room', rarity: 'common' },
        { count: 5, code: 'five_rooms', name: 'Regular', description: 'Joined 5 different study rooms', rarity: 'common' },
        { count: 10, code: 'ten_rooms', name: 'Dedicated Learner', description: 'Joined 10 different study rooms', rarity: 'rare' },
        { count: 25, code: 'twenty_five_rooms', name: 'Study Veteran', description: 'Joined 25 different study rooms', rarity: 'epic' },
      ];

      const milestone = MILESTONES.find((m) => m.count === roomCount);
      if (milestone) {
        const achResult = await client.query(
          `INSERT INTO achievements (code, name, description, rarity, condition_type, condition_value)
           VALUES ($1, $2, $3, $4, 'rooms', $5)
           ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code
           RETURNING id`,
          [milestone.code, milestone.name, milestone.description, milestone.rarity, milestone.count],
        );
        const achievementId = achResult.rows[0].id;
        const inserted = await client.query(
          `INSERT INTO user_achievements (user_id, achievement_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id, achievement_id) DO NOTHING
           RETURNING id`,
          [userId, achievementId],
        );
        if (inserted.rowCount > 0) {
          unlockedAchievement = { name: milestone.name, description: milestone.description, code: milestone.code, rarity: milestone.rarity };
        }
      }
    } catch (_) {
      // Achievement errors are non-fatal
    }

    await client.query('COMMIT');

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
        senderAvatarUrl: message.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${message.sender_user_id || 'user'}`,
      })),
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function leaveRoomById(userId, roomId, sessionId) {
  await query(
    `
      UPDATE session_participants
      SET left_at = CURRENT_TIMESTAMP
      WHERE session_id = $1
        AND user_id = $2
        AND left_at IS NULL
    `,
    [sessionId, userId],
  );

  await query(
    `
      UPDATE room_members
      SET last_joined_at = CURRENT_TIMESTAMP
      WHERE room_id = $1
        AND user_id = $2
    `,
    [roomId, userId],
  );

  return { ok: true, message: 'Left room successfully.' };
}

export async function closeRoomById(userId, roomId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const roomResult = await client.query(
      `SELECT * FROM study_rooms WHERE id = $1 LIMIT 1`,
      [roomId],
    );
    const room = roomResult.rows[0] || null;

    if (!room) {
      await client.query('ROLLBACK');
      const err = new Error('Room not found.');
      err.status = 404;
      throw err;
    }

    if (room.host_user_id !== userId) {
      await client.query('ROLLBACK');
      const err = new Error('Only the room creator can close this room.');
      err.status = 403;
      throw err;
    }

    await client.query(
      `UPDATE study_rooms SET status = 'archived' WHERE id = $1`,
      [roomId],
    );

    await client.query(
      `UPDATE room_sessions SET ended_at = CURRENT_TIMESTAMP WHERE room_id = $1 AND ended_at IS NULL`,
      [roomId],
    );

    await client.query(
      `
        UPDATE session_participants
        SET left_at = CURRENT_TIMESTAMP
        WHERE session_id IN (
          SELECT id FROM room_sessions WHERE room_id = $1
        )
          AND left_at IS NULL
      `,
      [roomId],
    );

    await client.query('COMMIT');

    return { ok: true, roomId, message: 'Room closed successfully.' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function getKnowledgeFeed() {
  const result = await query(
    `SELECT rm.id, rm.body, rm.created_at, rm.message_type, rm.room_id,
            sr.title AS room_title,
            up.display_name AS sender_name,
            COUNT(mr.user_id) AS reaction_count
     FROM room_messages rm
     LEFT JOIN study_rooms sr ON sr.id = rm.room_id
     LEFT JOIN user_profiles up ON up.user_id = rm.sender_user_id
     LEFT JOIN message_reactions mr ON mr.message_id = rm.id
     WHERE rm.deleted_at IS NULL
       AND rm.message_type IN ('ai', 'text')
     GROUP BY rm.id, sr.title, up.display_name
     HAVING COUNT(mr.user_id) >= 1 OR rm.message_type = 'ai'
     ORDER BY reaction_count DESC, rm.created_at DESC
     LIMIT 10`,
  );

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
