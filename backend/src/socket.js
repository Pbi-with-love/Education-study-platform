import { Server } from 'socket.io';
import { query } from './db.js';
import { verifyAccessToken } from './lib/auth.js';
import {
  generateWarmup,
  generateInactivityHint,
  generateDebateChallenge,
  generateDirectReply,
  generatePrivateReply,
  clearRoomHistory,
} from './lib/gemini.js';

// In-memory room state
const roomPresence = new Map(); // roomId -> Map<socketId, participant>
const roomLurkers = new Map();  // roomId -> Set<socketId>
const roomMeta = new Map();     // roomId -> meta object
// Per-room recent messages buffer for AI context
const roomRecentMessages = new Map(); // roomId -> Array<{senderName, body}>

function getOrCreateMeta(roomId, roomTitle = '') {
  if (!roomMeta.has(roomId)) {
    roomMeta.set(roomId, {
      phase: 'PROBLEM',
      roomTitle,
      pomodoro: null,
      questions: [],
      lastActivityAt: Date.now(),
      inactivityTimeoutId: null,
      coldStartTimeoutId: null,
      messageCount: 0,
    });
  }
  return roomMeta.get(roomId);
}

function getRecentMessages(roomId) {
  if (!roomRecentMessages.has(roomId)) {
    roomRecentMessages.set(roomId, []);
  }
  return roomRecentMessages.get(roomId);
}

function addRecentMessage(roomId, senderName, body) {
  const msgs = getRecentMessages(roomId);
  msgs.push({ senderName, body });
  if (msgs.length > 20) msgs.splice(0, msgs.length - 20);
}

function getRoomState(roomId) {
  if (!roomPresence.has(roomId)) {
    roomPresence.set(roomId, new Map());
  }
  return roomPresence.get(roomId);
}

function mapParticipant(member) {
  return {
    socketId: member.socketId,
    userId: member.userId,
    username: member.username,
    displayName: member.displayName,
    avatarUrl: member.avatarUrl,
    headline: member.headline,
    level: member.level,
    isMicOn: member.isMicOn,
    isCameraOn: member.isCameraOn,
    isScreenSharing: member.isScreenSharing,
    status: member.status || 'reading',
  };
}

async function loadSocketUser(userId) {
  const result = await query(
    `SELECT u.id, u.email, up.username, up.display_name, up.avatar_url, up.headline, up.level
     FROM users u LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE u.id = $1 LIMIT 1`,
    [userId],
  );
  return result.rows[0] || null;
}

async function loadRoom(roomId) {
  const result = await query(
    `SELECT id, host_user_id, title, status FROM study_rooms WHERE id = $1 LIMIT 1`,
    [roomId],
  );
  return result.rows[0] || null;
}

async function persistAiMessage(roomId, sessionId, body) {
  const result = await query(
    `INSERT INTO room_messages (room_id, session_id, sender_user_id, message_type, body)
     VALUES ($1, $2, NULL, 'ai', $3)
     RETURNING id, created_at`,
    [roomId, sessionId, body],
  );
  return result.rows[0];
}

async function broadcastRoomAiMessage(io, roomId, sessionId, text) {
  // Always emit — persist to DB in background, don't block on failure
  const tempId = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let msgId = tempId;
  let createdAt = new Date().toISOString();

  // Emit immediately so users see it without waiting for DB
  io.to(roomId).emit('ai:room:new', {
    id: msgId,
    roomId,
    sessionId,
    body: text,
    createdAt,
    senderUserId: null,
    senderName: 'NexusAI',
    senderAvatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=nexus-ai',
    messageType: 'ai',
  });

  // Persist async — don't await
  persistAiMessage(roomId, sessionId, text).catch((err) => {
    console.error('[AI] Failed to persist message:', err.message);
  });
}

function sendPrivateAiMessage(socket, text) {
  socket.emit('ai:private:new', {
    id: `priv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    body: text,
    createdAt: new Date().toISOString(),
  });
}

function resetInactivityTimer(io, roomId, sessionId) {
  const meta = roomMeta.get(roomId);
  if (!meta) return;

  if (meta.inactivityTimeoutId) {
    clearTimeout(meta.inactivityTimeoutId);
  }

  meta.lastActivityAt = Date.now();
  meta.inactivityTimeoutId = setTimeout(async () => {
    const state = roomPresence.get(roomId);
    if (!state || state.size === 0) return;

    const recentMessages = getRecentMessages(roomId);
    const text = await generateInactivityHint(roomId, meta.roomTitle, meta.phase, recentMessages);
    if (text) await broadcastRoomAiMessage(io, roomId, sessionId, text);

    resetInactivityTimer(io, roomId, sessionId);
  }, 10 * 60 * 1000);
}

function cleanupRoom(roomId) {
  const meta = roomMeta.get(roomId);
  if (meta) {
    if (meta.inactivityTimeoutId) clearTimeout(meta.inactivityTimeoutId);
    if (meta.coldStartTimeoutId) clearTimeout(meta.coldStartTimeoutId);
    if (meta.pomodoro?.timeoutId) clearTimeout(meta.pomodoro.timeoutId);
  }
  roomPresence.delete(roomId);
  roomMeta.delete(roomId);
  roomLurkers.delete(roomId);
  roomRecentMessages.delete(roomId);
  clearRoomHistory(roomId);
}

function removeFromRoom(socket, roomId) {
  const state = roomPresence.get(roomId);
  if (!state) return;

  state.delete(socket.id);
  socket.leave(roomId);

  if (state.size === 0) {
    cleanupRoom(roomId);
    return;
  }

  socket.to(roomId).emit('room:presence', {
    roomId,
    participants: Array.from(state.values()).map(mapParticipant),
  });
}

function getPomodoroSyncPayload(roomId) {
  const meta = roomMeta.get(roomId);
  if (!meta?.pomodoro) return null;

  const p = meta.pomodoro;
  return {
    roomId,
    cycleType: p.cycleType,
    endsAt: p.endsAt,
    status: p.status,
    remainingMs: p.remainingMs,
  };
}

export function createSocketServer(httpServer, corsOrigin) {
  const io = new Server(httpServer, {
    cors: { origin: corsOrigin, credentials: true },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Access token is required.'));

      const payload = verifyAccessToken(token);
      const user = await loadSocketUser(payload.sub);

      if (!user) return next(new Error('User not found.'));
      socket.data.user = user;
      return next();
    } catch (_) {
      return next(new Error('Socket authentication failed.'));
    }
  });

  io.on('connection', (socket) => {
    // ─── Room Join ──────────────────────────────────────────────────────────
    socket.on('room:join', async ({ roomId, sessionId, mediaState, lurk }) => {
      if (!roomId || !sessionId) return;

      const state = getRoomState(roomId);
      // Load room title for AI context
      const roomData = await loadRoom(roomId);
      const meta = getOrCreateMeta(roomId, roomData?.title || '');
      const currentUser = socket.data.user;

      socket.data.roomId = roomId;
      socket.data.sessionId = sessionId;
      socket.data.isLurker = Boolean(lurk);

      socket.join(roomId);

      if (lurk) {
        // Lurk mode: invisible participant
        if (!roomLurkers.has(roomId)) roomLurkers.set(roomId, new Set());
        roomLurkers.get(roomId).add(socket.id);

        socket.emit('room:joined', {
          roomId,
          sessionId,
          participants: Array.from(state.values()).map(mapParticipant),
          selfSocketId: socket.id,
          phase: meta.phase,
          pomodoroState: getPomodoroSyncPayload(roomId),
          questions: meta.questions,
          isLurker: true,
        });
        return;
      }

      const participant = {
        socketId: socket.id,
        userId: currentUser.id,
        username: currentUser.username,
        displayName: currentUser.display_name,
        avatarUrl: currentUser.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${currentUser.id}`,
        headline: currentUser.headline,
        level: currentUser.level,
        isMicOn: Boolean(mediaState?.isMicOn),
        isCameraOn: Boolean(mediaState?.isCameraOn),
        isScreenSharing: Boolean(mediaState?.isScreenSharing),
        status: 'reading',
      };

      const existingParticipants = Array.from(state.values()).map(mapParticipant);
      const isFirstUser = existingParticipants.length === 0;

      state.set(socket.id, participant);

      socket.emit('room:joined', {
        roomId,
        sessionId,
        participants: existingParticipants,
        selfSocketId: socket.id,
        phase: meta.phase,
        pomodoroState: getPomodoroSyncPayload(roomId),
        questions: meta.questions,
        isLurker: false,
      });

      socket.to(roomId).emit('room:user-joined', {
        roomId,
        participant: mapParticipant(participant),
      });

      io.to(roomId).emit('room:presence', {
        roomId,
        participants: Array.from(state.values()).map(mapParticipant),
      });

      // Cold start: inject warm-up if first user in empty room
      if (isFirstUser) {
        if (meta.coldStartTimeoutId) clearTimeout(meta.coldStartTimeoutId);
        meta.coldStartTimeoutId = setTimeout(async () => {
          const currentState = roomPresence.get(roomId);
          if (!currentState || currentState.size === 0) return;
          const text = await generateWarmup(roomId, meta.roomTitle, meta.phase);
          if (text) await broadcastRoomAiMessage(io, roomId, sessionId, text);
        }, 4000);
      } else {
        // Welcome subsequent users with a static message — no API call
        const userName = currentUser.display_name || currentUser.username;
        broadcastRoomAiMessage(io, roomId, sessionId, `👋 Welcome **${userName}** to the room!`);
      }

      // Start/reset inactivity timer
      resetInactivityTimer(io, roomId, sessionId);
    });

    // ─── Room Leave ─────────────────────────────────────────────────────────
    socket.on('room:leave', ({ roomId }) => {
      if (!roomId) return;

      if (socket.data.isLurker) {
        const lurkers = roomLurkers.get(roomId);
        if (lurkers) lurkers.delete(socket.id);
        socket.leave(roomId);
        socket.data.roomId = null;
        socket.data.sessionId = null;
        return;
      }

      removeFromRoom(socket, roomId);
      socket.to(roomId).emit('room:user-left', { roomId, socketId: socket.id });
      socket.data.roomId = null;
      socket.data.sessionId = null;
    });

    // ─── Phase Control ──────────────────────────────────────────────────────
    socket.on('room:phase:set', async ({ roomId, phase }) => {
      if (!roomId || !['PROBLEM', 'DISCUSSION', 'SOLUTION'].includes(phase)) return;

      const room = await loadRoom(roomId);
      if (!room || room.host_user_id !== socket.data.user.id) return;

      const meta = getOrCreateMeta(roomId);
      meta.phase = phase;

      io.to(roomId).emit('room:phase:changed', { roomId, phase });
    });

    // ─── Presence Status ────────────────────────────────────────────────────
    socket.on('participant:status', ({ roomId, status }) => {
      if (!['coding', 'reading', 'stuck'].includes(status)) return;

      const state = roomPresence.get(roomId);
      if (!state?.has(socket.id)) return;

      const participant = state.get(socket.id);
      participant.status = status;

      io.to(roomId).emit('participant:status', {
        roomId,
        socketId: socket.id,
        userId: socket.data.user.id,
        status,
      });
    });

    // ─── Media State ────────────────────────────────────────────────────────
    socket.on('participant:media', ({ roomId, isMicOn, isCameraOn }) => {
      const state = roomPresence.get(roomId);
      if (!state?.has(socket.id)) return;

      const participant = state.get(socket.id);
      participant.isMicOn = Boolean(isMicOn);
      participant.isCameraOn = Boolean(isCameraOn);

      io.to(roomId).emit('participant:media', {
        roomId,
        participant: mapParticipant(participant),
      });
    });

    socket.on('participant:screen-share', ({ roomId, isScreenSharing }) => {
      const state = roomPresence.get(roomId);
      if (!state?.has(socket.id)) return;

      const participant = state.get(socket.id);
      participant.isScreenSharing = Boolean(isScreenSharing);

      io.to(roomId).emit('participant:screen-share', {
        roomId,
        participant: mapParticipant(participant),
      });
    });

    // ─── Chat ───────────────────────────────────────────────────────────────
    socket.on('chat:send', ({ roomId, sessionId, body }) => {
      const trimmedBody = String(body || '').trim();
      if (!roomId || !sessionId || !trimmedBody) return;

      const user = socket.data.user;
      const senderName = user.display_name || user.username || user.email;
      const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const createdAt = new Date().toISOString();

      // Emit immediately so all clients see the message without waiting for DB
      io.to(roomId).emit('chat:new', {
        id: msgId,
        roomId,
        sessionId,
        body: trimmedBody,
        createdAt,
        senderUserId: user.id,
        senderName,
        senderAvatarUrl: user.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.id}`,
        messageType: 'text',
      });

      // Persist to DB async — don't block the broadcast
      query(
        `INSERT INTO room_messages (room_id, session_id, sender_user_id, message_type, body)
         VALUES ($1, $2, $3, 'text', $4)`,
        [roomId, sessionId, user.id, trimmedBody],
      ).catch((err) => console.error('[chat:send] DB persist error:', err.message));

      // Track message for AI context
      addRecentMessage(roomId, senderName, trimmedBody);

      // Reset inactivity timer
      resetInactivityTimer(io, roomId, sessionId);

      // Cancel cold start if chat happened quickly
      const meta = roomMeta.get(roomId);
      if (meta?.coldStartTimeoutId) {
        clearTimeout(meta.coldStartTimeoutId);
        meta.coldStartTimeoutId = null;
      }

      // AI debate trigger: every 5th message in DISCUSSION or SOLUTION, 30% chance
      if (meta) {
        meta.messageCount = (meta.messageCount || 0) + 1;
        if (
          meta.messageCount % 5 === 0 &&
          ['DISCUSSION', 'SOLUTION'].includes(meta.phase) &&
          Math.random() < 0.3
        ) {
          setTimeout(async () => {
            const recentMessages = getRecentMessages(roomId);
            const text = await generateDebateChallenge(roomId, meta.roomTitle, meta.phase, recentMessages);
            if (text) await broadcastRoomAiMessage(io, roomId, sessionId, text);
          }, 1500);
        }
      }
    });

    // ─── Reactions ──────────────────────────────────────────────────────────
    socket.on('reaction:send', async ({ roomId, messageId, reaction }) => {
      if (!roomId || !messageId || !reaction) return;

      const user = socket.data.user;
      const validReactions = ['👍', '🤯', '❓', '🔥', '💯'];
      if (!validReactions.includes(reaction)) return;

      try {
        await query(
          `INSERT INTO message_reactions (message_id, user_id, reaction_code)
           VALUES ($1, $2, $3)
           ON CONFLICT (message_id, user_id, reaction_code) DO NOTHING`,
          [messageId, user.id, reaction],
        );

        io.to(roomId).emit('reaction:new', {
          roomId,
          messageId,
          reaction,
          userId: user.id,
          username: user.display_name || user.username,
        });
      } catch (_) {
        // Message may not exist, ignore
      }
    });

    socket.on('reaction:remove', async ({ roomId, messageId, reaction }) => {
      if (!roomId || !messageId || !reaction) return;

      const user = socket.data.user;

      try {
        await query(
          `DELETE FROM message_reactions
           WHERE message_id = $1 AND user_id = $2 AND reaction_code = $3`,
          [messageId, user.id, reaction],
        );

        io.to(roomId).emit('reaction:removed', {
          roomId,
          messageId,
          reaction,
          userId: user.id,
        });
      } catch (_) {}
    });

    // ─── Anonymous Questions ─────────────────────────────────────────────────
    socket.on('question:ask', ({ roomId, body, isAnonymous }) => {
      if (!roomId || !String(body || '').trim()) return;

      const user = socket.data.user;
      const meta = getOrCreateMeta(roomId);
      const trimmedBody = String(body).trim();

      const question = {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        body: trimmedBody,
        isAnonymous: Boolean(isAnonymous),
        senderUserId: user.id,
        senderName: isAnonymous ? 'Anonymous' : (user.display_name || user.username),
        voteCount: 0,
        voters: new Set(),
        createdAt: new Date().toISOString(),
      };

      meta.questions.push(question);

      io.to(roomId).emit('question:new', {
        id: question.id,
        body: question.body,
        isAnonymous: question.isAnonymous,
        senderName: question.senderName,
        voteCount: question.voteCount,
        createdAt: question.createdAt,
      });
    });

    socket.on('question:upvote', ({ roomId, questionId }) => {
      if (!roomId || !questionId) return;

      const meta = roomMeta.get(roomId);
      if (!meta) return;

      const question = meta.questions.find((q) => q.id === questionId);
      if (!question) return;

      const userId = socket.data.user.id;
      if (question.voters.has(userId)) {
        // Toggle off
        question.voters.delete(userId);
        question.voteCount = Math.max(0, question.voteCount - 1);
      } else {
        question.voters.add(userId);
        question.voteCount += 1;
      }

      io.to(roomId).emit('question:upvoted', {
        roomId,
        questionId,
        voteCount: question.voteCount,
      });
    });

    // ─── Room AI (host-only public questions) ───────────────────────────────
    socket.on('ai:room:ask', async ({ roomId, sessionId, body }) => {
      if (!roomId || !String(body || '').trim()) return;
      const room = await loadRoom(roomId);
      if (!room || room.host_user_id !== socket.data.user.id) return; // host only

      const trimmed = String(body).trim();
      const meta = getOrCreateMeta(roomId);
      const senderName = socket.data.user.display_name || socket.data.user.username;

      // broadcast host's question to room so everyone sees it
      io.to(roomId).emit('ai:room:new', {
        id: `q-${Date.now()}`,
        body: trimmed,
        createdAt: new Date().toISOString(),
        senderName,
        senderAvatarUrl: socket.data.user.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${socket.data.user.id}`,
        isQuestion: true,
      });

      addRecentMessage(roomId, senderName, trimmed);
      const recentMessages = getRecentMessages(roomId);
      const text = await generateDirectReply(roomId, meta.roomTitle, meta.phase, trimmed, senderName, recentMessages);
      if (text) await broadcastRoomAiMessage(io, roomId, sessionId, text);
    });

    // ─── Private AI (per-user private conversation) ─────────────────────────
    socket.on('ai:private:ask', async ({ body }) => {
      if (!String(body || '').trim()) return;
      const user = socket.data.user;
      const trimmed = String(body).trim();
      const text = await generatePrivateReply(user.id, trimmed, user.display_name || user.username);
      if (text) sendPrivateAiMessage(socket, text);
    });

    // ─── Pomodoro ───────────────────────────────────────────────────────────
    socket.on('pomodoro:start', async ({ roomId, sessionId, cycleType, durationMinutes }) => {
      if (!roomId) return;

      const room = await loadRoom(roomId);
      if (!room || room.host_user_id !== socket.data.user.id) return;

      const validTypes = ['focus', 'short_break', 'long_break'];
      const type = validTypes.includes(cycleType) ? cycleType : 'focus';
      const duration = Number(durationMinutes) > 0 ? Number(durationMinutes) : 25;

      const meta = getOrCreateMeta(roomId);

      // Cancel existing pomodoro if any
      if (meta.pomodoro?.timeoutId) {
        clearTimeout(meta.pomodoro.timeoutId);
      }

      const endsAt = Date.now() + duration * 60 * 1000;

      let cycleId = null;
      try {
        const result = await query(
          `INSERT INTO pomodoro_cycles (room_id, session_id, started_by_user_id, cycle_type, duration_minutes, sync_status)
           VALUES ($1, $2, $3, $4, $5, 'running')
           RETURNING id`,
          [roomId, sessionId || null, socket.data.user.id, type, duration],
        );
        cycleId = result.rows[0].id;
      } catch (_) {}

      const timeoutId = setTimeout(async () => {
        const currentMeta = roomMeta.get(roomId);
        if (!currentMeta || currentMeta.pomodoro?.cycleId !== cycleId) return;
        currentMeta.pomodoro = null;

        if (cycleId) {
          try {
            await query(
              `UPDATE pomodoro_cycles SET sync_status='completed', ended_at=CURRENT_TIMESTAMP WHERE id=$1`,
              [cycleId],
            );
          } catch (_) {}
        }

        io.to(roomId).emit('pomodoro:ended', { roomId, cycleType: type });
      }, duration * 60 * 1000);

      meta.pomodoro = { cycleId, cycleType: type, endsAt, status: 'running', remainingMs: null, timeoutId };

      io.to(roomId).emit('pomodoro:sync', {
        roomId,
        cycleType: type,
        endsAt,
        status: 'running',
        remainingMs: null,
      });
    });

    socket.on('pomodoro:pause', async ({ roomId }) => {
      if (!roomId) return;

      const room = await loadRoom(roomId);
      if (!room || room.host_user_id !== socket.data.user.id) return;

      const meta = roomMeta.get(roomId);
      if (!meta?.pomodoro || meta.pomodoro.status !== 'running') return;

      const p = meta.pomodoro;
      clearTimeout(p.timeoutId);
      p.remainingMs = Math.max(0, p.endsAt - Date.now());
      p.endsAt = null;
      p.status = 'paused';
      p.timeoutId = null;

      if (p.cycleId) {
        try {
          await query(`UPDATE pomodoro_cycles SET sync_status='paused' WHERE id=$1`, [p.cycleId]);
        } catch (_) {}
      }

      io.to(roomId).emit('pomodoro:sync', {
        roomId,
        cycleType: p.cycleType,
        endsAt: null,
        status: 'paused',
        remainingMs: p.remainingMs,
      });
    });

    socket.on('pomodoro:resume', async ({ roomId }) => {
      if (!roomId) return;

      const room = await loadRoom(roomId);
      if (!room || room.host_user_id !== socket.data.user.id) return;

      const meta = roomMeta.get(roomId);
      if (!meta?.pomodoro || meta.pomodoro.status !== 'paused') return;

      const p = meta.pomodoro;
      const endsAt = Date.now() + (p.remainingMs || 0);
      const cycleId = p.cycleId;

      const timeoutId = setTimeout(async () => {
        const currentMeta = roomMeta.get(roomId);
        if (!currentMeta || currentMeta.pomodoro?.cycleId !== cycleId) return;
        currentMeta.pomodoro = null;

        if (cycleId) {
          try {
            await query(
              `UPDATE pomodoro_cycles SET sync_status='completed', ended_at=CURRENT_TIMESTAMP WHERE id=$1`,
              [cycleId],
            );
          } catch (_) {}
        }

        io.to(roomId).emit('pomodoro:ended', { roomId, cycleType: p.cycleType });
      }, p.remainingMs || 0);

      p.endsAt = endsAt;
      p.remainingMs = null;
      p.status = 'running';
      p.timeoutId = timeoutId;

      if (p.cycleId) {
        try {
          await query(`UPDATE pomodoro_cycles SET sync_status='running' WHERE id=$1`, [p.cycleId]);
        } catch (_) {}
      }

      io.to(roomId).emit('pomodoro:sync', {
        roomId,
        cycleType: p.cycleType,
        endsAt,
        status: 'running',
        remainingMs: null,
      });
    });

    socket.on('pomodoro:cancel', async ({ roomId }) => {
      if (!roomId) return;

      const room = await loadRoom(roomId);
      if (!room || room.host_user_id !== socket.data.user.id) return;

      const meta = roomMeta.get(roomId);
      if (!meta?.pomodoro) return;

      const p = meta.pomodoro;
      if (p.timeoutId) clearTimeout(p.timeoutId);

      if (p.cycleId) {
        try {
          await query(
            `UPDATE pomodoro_cycles SET sync_status='cancelled', ended_at=CURRENT_TIMESTAMP WHERE id=$1`,
            [p.cycleId],
          );
        } catch (_) {}
      }

      meta.pomodoro = null;
      io.to(roomId).emit('pomodoro:ended', { roomId });
    });

    // ─── WebRTC Signaling ────────────────────────────────────────────────────
    socket.on('webrtc:offer', ({ targetSocketId, roomId, description }) => {
      socket.to(targetSocketId).emit('webrtc:offer', { roomId, sourceSocketId: socket.id, description });
    });

    socket.on('webrtc:answer', ({ targetSocketId, roomId, description }) => {
      socket.to(targetSocketId).emit('webrtc:answer', { roomId, sourceSocketId: socket.id, description });
    });

    socket.on('webrtc:ice-candidate', ({ targetSocketId, roomId, candidate }) => {
      socket.to(targetSocketId).emit('webrtc:ice-candidate', { roomId, sourceSocketId: socket.id, candidate });
    });

    socket.on('screen-share:offer', ({ targetSocketId, roomId, description }) => {
      socket.to(targetSocketId).emit('screen-share:offer', { roomId, sourceSocketId: socket.id, description });
    });

    socket.on('screen-share:answer', ({ targetSocketId, roomId, description }) => {
      socket.to(targetSocketId).emit('screen-share:answer', { roomId, sourceSocketId: socket.id, description });
    });

    socket.on('screen-share:ice-candidate', ({ targetSocketId, roomId, candidate }) => {
      socket.to(targetSocketId).emit('screen-share:ice-candidate', { roomId, sourceSocketId: socket.id, candidate });
    });

    // ─── Room Close ──────────────────────────────────────────────────────────
    socket.on('room:close', async ({ roomId }) => {
      if (!roomId) return;

      const room = await loadRoom(roomId);
      if (!room || room.host_user_id !== socket.data.user.id) {
        socket.emit('room:close:error', { roomId, message: 'Only the room creator can close this room.' });
        return;
      }

      await query(`UPDATE study_rooms SET status = 'archived' WHERE id = $1`, [roomId]);
      await query(
        `UPDATE room_sessions SET ended_at = CURRENT_TIMESTAMP WHERE room_id = $1 AND ended_at IS NULL`,
        [roomId],
      );

      io.to(roomId).emit('room:closed', {
        roomId,
        closedByUserId: socket.data.user.id,
        message: 'The room host has closed this room.',
      });

      const state = roomPresence.get(roomId);
      if (state) {
        for (const socketId of state.keys()) {
          const memberSocket = io.sockets.sockets.get(socketId);
          if (memberSocket) {
            memberSocket.leave(roomId);
            memberSocket.data.roomId = null;
            memberSocket.data.sessionId = null;
          }
        }
      }

      cleanupRoom(roomId);
    });

    // ─── Disconnect ──────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      const roomId = socket.data.roomId;
      if (!roomId) return;

      if (socket.data.isLurker) {
        const lurkers = roomLurkers.get(roomId);
        if (lurkers) lurkers.delete(socket.id);
        return;
      }

      removeFromRoom(socket, roomId);
      socket.to(roomId).emit('room:user-left', { roomId, socketId: socket.id });
    });
  });

  return io;
}
