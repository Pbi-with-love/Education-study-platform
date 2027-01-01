import type { Page, WebSocketRoute } from '@playwright/test';
import type {
  Goal,
  HallSyncResult,
  LiveParticipant,
  MyQuestions,
  PomodoroState,
  Question,
  RoomPhase,
  RoomSnapshot,
  UnlockedAchievement,
} from '@nexus/contracts';
import {
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../../tests/helpers/fixtures';

export interface FakeSocketIoOptions {
  participants?: LiveParticipant[];
  phase?: RoomPhase | null;
  timer?: PomodoroState | null;
  controllerUserId?: string | null;
  isLurker?: boolean;
  messages?: RoomSnapshot['messages'];
  seating?: RoomSnapshot['seating'];
  sessionId?: string | null;
  goals?: { userId: string; goals: Goal[] }[];
  questions?: Question[];
  myQuestions?: MyQuestions;
  enableMediaAcks?: boolean;
}

export type ChatAckMode = 'normal' | 'hold' | 'hold-and-save' | 'refuse';

export interface SentChatPayload {
  roomId: string;
  sessionId: string;
  body: string;
  questionId?: string;
  clientMessageId?: string;
}

export type SocketTarget = 'room' | 'live' | 'all';

export interface FakeSocketIoController {
  drop: (target?: SocketTarget) => void;
  restore: (target?: SocketTarget) => void;
  say: (
    body: string,
    sender?: { id: string; displayName: string; avatarUrl: string | null },
    clientMessageId?: string | null,
  ) => void;
  emit: (event: string, payload: unknown, target?: SocketTarget) => void;
  sendAchievement: (achievement: UnlockedAchievement) => void;
  setChatAckMode: (mode: ChatAckMode, refusal?: { code: string; message: string }) => void;
  getJoinCount: () => number;
  getConnectionCount: (target?: SocketTarget) => number;
  getOpenCount: (target?: SocketTarget) => number;
  getMessages: () => RoomSnapshot['messages'];
  addMessages: (count: number, prefix?: string) => void;
  getSentChatPayloads: () => SentChatPayload[];
  setHallSyncResult: (result: HallSyncResult) => void;
}

const PACKET_RE = /^42(\d*)(\[[\s\S]*\])$/;

export async function installFakeSocketIo(
  page: Page,
  options: FakeSocketIoOptions = {},
): Promise<FakeSocketIoController> {
  let droppedRoom = false;
  let droppedLive = false;
  let joinCount = 0;
  let roomConnectionCount = 0;
  let liveConnectionCount = 0;
  let socketSeq = 0;
  let msgCounter = 0;
  let chatAckMode: ChatAckMode = 'normal';
  let chatRefusal: { code: string; message: string } = {
    code: 'CHAT_LOCKED',
    message: 'Chat is locked during PROBLEM phase.',
  };
  const activeSockets = new Set<WebSocketRoute>();
  const socketKinds = new Map<WebSocketRoute, 'live' | 'room'>();
  const socketNsSids = new Map<WebSocketRoute, string>();

  let currentPhase: RoomPhase | null =
    options.phase !== undefined ? options.phase : fixtureSnapshot.phase;
  let currentTimer: PomodoroState | null = options.timer ?? fixtureSnapshot.timer;
  const currentParticipants: LiveParticipant[] = (
    options.participants ?? fixtureSnapshot.participants
  ).map((p) => ({ ...p }));
  const currentMessages: RoomSnapshot['messages'] = (
    options.messages ?? fixtureSnapshot.messages
  ).map((m) => ({ ...m, reactions: [...m.reactions] }));
  const savedByClientId = new Map<string, RoomSnapshot['messages'][number] & {
    roomId: string;
    sessionId: string;
    messageType: 'text';
    clientMessageId: string | null;
  }>();
  const sentChatPayloads: SentChatPayload[] = [];
  let hallSyncResult: HallSyncResult = {
    epoch: 'e2e-epoch-1',
    revisions: { tables: 1, friends: 1, preferences: 1 },
  };
  let nextTimestampMs = Math.max(
    Date.parse('2026-12-20T10:20:00.000Z'),
    ...currentMessages.map((m) => Date.parse(m.createdAt) || 0),
  );
  function nextIsoTimestamp(): string {
    nextTimestampMs += 1000;
    return new Date(nextTimestampMs).toISOString();
  }
  const currentGoalsByUser = new Map<string, Goal[]>(
    (options.goals ?? fixtureSnapshot.goals).map((entry) => [
      entry.userId,
      entry.goals.map((g) => ({ ...g })),
    ]),
  );
  const currentQuestions: Question[] = (options.questions ?? fixtureSnapshot.questions).map((q) => ({
    ...q,
    author: q.author ? { ...q.author } : null,
    acceptedAnswer: q.acceptedAnswer ? { ...q.acceptedAnswer } : null,
  }));
  const currentMyQuestions: MyQuestions = {
    askedIds: [...(options.myQuestions ?? fixtureSnapshot.myQuestions).askedIds],
    votedIds: [...(options.myQuestions ?? fixtureSnapshot.myQuestions).votedIds],
  };
  let goalCounter = 0;
  let questionCounter = 0;

  function matchesTarget(ws: WebSocketRoute, target: SocketTarget): boolean {
    if (target === 'all') return true;
    return socketKinds.get(ws) === target;
  }

  function broadcast(event: string, payload: unknown, target: SocketTarget = 'room') {
    const frame = `42${JSON.stringify([event, payload])}`;
    for (const ws of activeSockets) {
      if (!matchesTarget(ws, target)) continue;
      const kind = socketKinds.get(ws);
      if ((kind === 'room' && droppedRoom) || (kind === 'live' && droppedLive)) continue;
      try {
        ws.send(frame);
      } catch {
        activeSockets.delete(ws);
      }
    }
  }

  function sendAck(ws: WebSocketRoute, ackId: string, result: unknown) {
    if (!ackId) return;
    try {
      ws.send(`43${ackId}${JSON.stringify([result])}`);
    } catch {
      // ignore closed socket
    }
  }

  await page.routeWebSocket(/socket\.io/, (ws) => {
    const hasOpenLive = Array.from(activeSockets).some((s) => socketKinds.get(s) === 'live');
    if (droppedRoom && droppedLive) {
      roomConnectionCount += 1;
      ws.close();
      return;
    }
    if (droppedLive && !hasOpenLive) {
      liveConnectionCount += 1;
      ws.close();
      return;
    }
    if (droppedRoom && hasOpenLive) {
      roomConnectionCount += 1;
      ws.close();
      return;
    }

    socketSeq += 1;
    const mySeq = socketSeq;
    const nsSid = `e2e-ns-${mySeq}`;
    const initialKind: 'live' | 'room' = hasOpenLive ? 'room' : 'live';
    if (initialKind === 'room') {
      roomConnectionCount += 1;
    } else {
      liveConnectionCount += 1;
    }

    activeSockets.add(ws);
    socketKinds.set(ws, initialKind);
    socketNsSids.set(ws, nsSid);
    // The server pings in Engine.IO v4; without it the client drops the socket after 45 s.
    const ping = setInterval(() => {
      try {
        ws.send('2');
      } catch {
        clearInterval(ping);
      }
    }, 25_000);
    ping.unref();
    ws.onClose(() => {
      clearInterval(ping);
      activeSockets.delete(ws);
      socketKinds.delete(ws);
      socketNsSids.delete(ws);
    });

    // Engine.IO v4 open packet
    ws.send(
      `0{"sid":"e2e-sid-${mySeq}","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}`,
    );

    ws.onMessage((raw) => {
      const kind = socketKinds.get(ws);
      if ((kind === 'room' && droppedRoom) || (kind === 'live' && droppedLive)) return;
      const msg = typeof raw === 'string' ? raw : raw.toString('utf8');

      if (msg === '2') {
        ws.send('3');
        return;
      }

      if (msg.startsWith('40')) {
        ws.send(`40{"sid":"${nsSid}"}`);
        return;
      }

      const match = PACKET_RE.exec(msg);
      if (!match) return;
      const [, ackId, jsonStr] = match;

      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonStr);
      } catch {
        return;
      }
      if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') return;
      const [event, payload = {}] = parsed as [string, Record<string, unknown>];

      if (event === 'hall:sync') {
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true, data: hallSyncResult }])}`);
        }
        return;
      }

      if (event === 'room:join') {
        if (socketKinds.get(ws) !== 'room') {
          socketKinds.set(ws, 'room');
          liveConnectionCount = Math.max(0, liveConnectionCount - 1);
          roomConnectionCount += 1;
        }
        joinCount += 1;
        const myNsSid = socketNsSids.get(ws) ?? 'e2e-ns-1';
        const snapshot: RoomSnapshot = {
          roomId: (payload.roomId as string) || fixtureSnapshot.roomId,
          sessionId:
            options.sessionId !== undefined
              ? options.sessionId
              : (payload.sessionId as string) || fixtureSnapshot.sessionId,
          ...(options.seating ? { seating: options.seating, entryRequestId: payload.requestId as string } : {}),
          isLurker: options.isLurker ?? Boolean(payload.lurk),
          phase: currentPhase,
          timer: currentTimer,
          groupId: null,
          controllerUserId:
            options.controllerUserId !== undefined
              ? options.controllerUserId
              : fixtureSnapshot.controllerUserId,
          viewerCount: fixtureSnapshot.viewerCount,
          previewEnabled: true,
          previewRevision: 0,
          previewPending: false,
          goals: Array.from(currentGoalsByUser.entries()).map(([userId, goals]) => ({
            userId,
            goals: goals.map((g) => ({ ...g })),
          })),
          questions: currentQuestions.map((q) => ({ ...q })),
          myQuestions: {
            askedIds: [...currentMyQuestions.askedIds],
            votedIds: [...currentMyQuestions.votedIds],
          },
          serverTime: Date.now(),
          // The client's socket.id is the namespace sid below; a test sets another id for an older tab.
          participants: currentParticipants.map((p) =>
            p.socketId === fixtureSelfLiveParticipant.socketId ? { ...p, socketId: myNsSid } : { ...p },
          ),
          messages: currentMessages.slice(-50).map((m) => ({ ...m, reactions: [...m.reactions] })),
        };
        sendAck(ws, ackId, { ok: true, data: snapshot });
        return;
      }

      if (event === 'chat:send') {
        sentChatPayloads.push({
          roomId: payload.roomId as string,
          sessionId: payload.sessionId as string,
          body: payload.body as string,
          questionId: payload.questionId as string | undefined,
          clientMessageId: payload.clientMessageId as string | undefined,
        });
        if (chatAckMode === 'hold') {
          return;
        }
        if (chatAckMode === 'refuse') {
          sendAck(ws, ackId, { ok: false, code: chatRefusal.code, message: chatRefusal.message });
          return;
        }
        const cid = (payload.clientMessageId as string | undefined) ?? null;
        if (cid && savedByClientId.has(cid)) {
          const existingMsg = savedByClientId.get(cid)!;
          sendAck(ws, ackId, { ok: true, data: existingMsg });
          return;
        }
        msgCounter += 1;
        const message = {
          id: `msg-e2e-${msgCounter}`,
          questionId: (payload.questionId as string | null | undefined) ?? null,
          roomId: payload.roomId as string,
          sessionId: payload.sessionId as string,
          body: payload.body as string,
          createdAt: nextIsoTimestamp(),
          senderUserId: fixtureUser.id,
          senderName: fixtureUser.displayName,
          senderAvatarUrl: fixtureUser.avatarUrl,
          messageType: 'text' as const,
          clientMessageId: cid,
        };
        const stored = { ...message, reactions: [] };
        currentMessages.push(stored);
        if (cid) {
          savedByClientId.set(cid, stored);
        }
        if (message.questionId) {
          const targetQ = currentQuestions.find((q) => q.id === message.questionId);
          if (targetQ) {
            targetQ.answerCount += 1;
            broadcast('question:updated', { roomId: payload.roomId, question: { ...targetQ } });
          }
        }
        if (chatAckMode === 'hold-and-save') {
          return;
        }
        sendAck(ws, ackId, { ok: true, data: message });
        broadcast('chat:new', message);
        return;
      }

      if (event === 'pomodoro:start') {
        currentTimer = {
          roomId: payload.roomId as string,
          cycleType: (payload.cycleType as PomodoroState['cycleType']) || 'focus',
          status: 'running',
          endsAt: Date.now() + ((payload.durationMinutes as number) || 25) * 60 * 1000,
          remainingMs: null,
        };
        sendAck(ws, ackId, { ok: true });
        broadcast('pomodoro:sync', currentTimer);
        return;
      }

      if (event === 'pomodoro:pause') {
        if (currentTimer) {
          currentTimer = {
            ...currentTimer,
            status: 'paused',
            endsAt: null,
            remainingMs: currentTimer.endsAt
              ? Math.max(0, currentTimer.endsAt - Date.now())
              : 60_000,
          };
          sendAck(ws, ackId, { ok: true });
          broadcast('pomodoro:sync', currentTimer);
        } else {
          sendAck(ws, ackId, { ok: true });
        }
        return;
      }

      if (event === 'pomodoro:resume') {
        if (currentTimer) {
          currentTimer = {
            ...currentTimer,
            status: 'running',
            endsAt: Date.now() + (currentTimer.remainingMs ?? 60_000),
            remainingMs: null,
          };
          sendAck(ws, ackId, { ok: true });
          broadcast('pomodoro:sync', currentTimer);
        } else {
          sendAck(ws, ackId, { ok: true });
        }
        return;
      }

      if (event === 'pomodoro:cancel') {
        currentTimer = null;
        sendAck(ws, ackId, { ok: true });
        broadcast('pomodoro:ended', { roomId: payload.roomId });
        return;
      }

      if (event === 'room:phase:set') {
        currentPhase = payload.phase as RoomPhase;
        sendAck(ws, ackId, { ok: true });
        broadcast('room:phase:changed', { roomId: payload.roomId, phase: currentPhase });
        return;
      }

      if (event === 'participant:status') {
        const self = currentParticipants.find((p) => p.userId === fixtureUser.id);
        if (self) {
          self.status = payload.status as LiveParticipant['status'];
          sendAck(ws, ackId, { ok: true });
          broadcast('participant:updated', { roomId: payload.roomId, participant: { ...self } });
          return;
        }
        sendAck(ws, ackId, { ok: true });
        return;
      }

      if (event === 'reaction:send') {
        const msgObj = currentMessages.find((m) => m.id === payload.messageId);
        if (msgObj) {
          msgObj.reactions.push({
            reaction: payload.reaction as string,
            userId: fixtureUser.id,
            username: fixtureUser.username,
          });
        }
        sendAck(ws, ackId, { ok: true });
        broadcast('reaction:new', {
          roomId: payload.roomId,
          messageId: payload.messageId,
          reaction: payload.reaction,
          userId: fixtureUser.id,
          username: fixtureUser.username,
        });
        return;
      }

      if (event === 'reaction:remove') {
        const msgObj = currentMessages.find((m) => m.id === payload.messageId);
        if (msgObj) {
          msgObj.reactions = msgObj.reactions.filter(
            (r) => !(r.reaction === payload.reaction && r.userId === fixtureUser.id),
          );
        }
        sendAck(ws, ackId, { ok: true });
        broadcast('reaction:removed', {
          roomId: payload.roomId,
          messageId: payload.messageId,
          reaction: payload.reaction,
          userId: fixtureUser.id,
        });
        return;
      }

      if (event === 'goal:set') {
        const existing = currentGoalsByUser.get(fixtureUser.id) ?? [];
        const existingById = new Map(existing.map((g) => [g.id, g]));
        const rawGoals = (payload.goals as Array<{ id?: string; text: string }>) ?? [];
        const nextGoals: Goal[] = rawGoals.map((g) => {
          const kept = g.id ? existingById.get(g.id) : undefined;
          if (kept) {
            return { id: kept.id, text: g.text.trim(), done: kept.done };
          }
          goalCounter += 1;
          return { id: `goal-e2e-${goalCounter}`, text: g.text.trim(), done: false };
        });
        currentGoalsByUser.set(fixtureUser.id, nextGoals);
        sendAck(ws, ackId, { ok: true });
        broadcast('goal:updated', {
          roomId: payload.roomId,
          userId: fixtureUser.id,
          goals: nextGoals,
        });
        return;
      }

      if (event === 'goal:toggle') {
        const list = currentGoalsByUser.get(fixtureUser.id) ?? [];
        const nextGoals = list.map((g) =>
          g.id === payload.goalId ? { ...g, done: Boolean(payload.done) } : g,
        );
        currentGoalsByUser.set(fixtureUser.id, nextGoals);
        sendAck(ws, ackId, { ok: true });
        broadcast('goal:updated', {
          roomId: payload.roomId,
          userId: fixtureUser.id,
          goals: nextGoals,
        });
        return;
      }

      if (event === 'question:ask') {
        questionCounter += 1;
        const isAnon = Boolean(payload.isAnonymous);
        const q: Question = {
          id: `q-e2e-${questionCounter}`,
          body: String(payload.body ?? '').trim(),
          isAnonymous: isAnon,
          author: isAnon
            ? null
            : {
                userId: fixtureUser.id,
                displayName: fixtureUser.displayName,
                avatarUrl: fixtureUser.avatarUrl,
              },
          createdAt: new Date(
            Date.parse('2026-12-20T10:30:00.000Z') + questionCounter * 1000,
          ).toISOString(),
          voteCount: 0,
          answerCount: 0,
          acceptedAnswer: null,
        };
        currentQuestions.push(q);
        currentMyQuestions.askedIds.push(q.id);
        sendAck(ws, ackId, { ok: true });
        broadcast('question:updated', { roomId: payload.roomId, question: { ...q } });
        broadcast('question:mine', {
          roomId: payload.roomId,
          askedIds: [...currentMyQuestions.askedIds],
          votedIds: [...currentMyQuestions.votedIds],
        });
        return;
      }

      if (event === 'question:vote') {
        const q = currentQuestions.find((item) => item.id === payload.questionId);
        if (q) {
          const want = Boolean(payload.vote);
          const had = currentMyQuestions.votedIds.includes(q.id);
          if (want && !had) {
            currentMyQuestions.votedIds.push(q.id);
            q.voteCount += 1;
          } else if (!want && had) {
            currentMyQuestions.votedIds = currentMyQuestions.votedIds.filter((id) => id !== q.id);
            q.voteCount = Math.max(0, q.voteCount - 1);
          }
          sendAck(ws, ackId, { ok: true });
          broadcast('question:updated', { roomId: payload.roomId, question: { ...q } });
          broadcast('question:mine', {
            roomId: payload.roomId,
            askedIds: [...currentMyQuestions.askedIds],
            votedIds: [...currentMyQuestions.votedIds],
          });
          return;
        }
        sendAck(ws, ackId, { ok: false, code: 'QUESTION_NOT_FOUND', message: 'Question not found.' });
        return;
      }

      if (event === 'question:accept') {
        const q = currentQuestions.find((item) => item.id === payload.questionId);
        const msgObj = currentMessages.find((m) => m.id === payload.messageId);
        if (q && msgObj) {
          q.acceptedAnswer = {
            messageId: msgObj.id,
            body: msgObj.body,
            createdAt: msgObj.createdAt,
            senderUserId: msgObj.senderUserId,
            senderName: msgObj.senderName ?? 'Deleted user',
            senderAvatarUrl: msgObj.senderAvatarUrl ?? '',
          };
          sendAck(ws, ackId, { ok: true });
          broadcast('question:updated', { roomId: payload.roomId, question: { ...q } });
          return;
        }
        sendAck(ws, ackId, { ok: false, code: 'MESSAGE_NOT_FOUND', message: 'Message not found.' });
        return;
      }

      if (event === 'message:delete') {
        const idx = currentMessages.findIndex((m) => m.id === payload.messageId);
        if (idx >= 0) currentMessages.splice(idx, 1);
        sendAck(ws, ackId, { ok: true });
        broadcast('message:deleted', { roomId: payload.roomId, messageId: payload.messageId });
        return;
      }

      if (event === 'question:delete') {
        const idx = currentQuestions.findIndex((q) => q.id === payload.questionId);
        if (idx >= 0) currentQuestions.splice(idx, 1);
        sendAck(ws, ackId, { ok: true });
        broadcast('question:deleted', { roomId: payload.roomId, questionId: payload.questionId });
        return;
      }

      if (options.enableMediaAcks && event === 'media:join') {
        sendAck(ws, ackId, {
          ok: true,
          data: {
            url: 'ws://127.0.0.1:7880',
            token: 'e2e-av-jwt',
            expiresAt: '2026-12-31T23:59:59.000Z',
            mediaEpoch: 1,
            grantId: '55555555-5555-4555-8555-555555555555',
            screen: {
              url: 'ws://127.0.0.1:7880',
              token: 'e2e-screen-jwt',
              expiresAt: '2026-12-31T23:59:59.000Z',
            },
          },
        });
        return;
      }

      if (options.enableMediaAcks && event === 'media:source') {
        const enabled = Boolean(payload.enabled);
        const source = String(payload.source ?? '');
        const status = !enabled ? 'stopped' : source === 'screen_share' ? 'pending' : 'active';
        sendAck(ws, ackId, { ok: true, data: { status, revision: 1 } });
        return;
      }

      if (options.enableMediaAcks && event === 'media:leave') {
        sendAck(ws, ackId, { ok: true, data: { status: 'stopped', revision: 1 } });
        return;
      }

      sendAck(ws, ackId, { ok: true });
    });
  });

  return {
    drop(target: SocketTarget = 'room') {
      if (target === 'room' || target === 'all') droppedRoom = true;
      if (target === 'live' || target === 'all') droppedLive = true;
      for (const ws of [...activeSockets]) {
        if (!matchesTarget(ws, target)) continue;
        activeSockets.delete(ws);
        socketKinds.delete(ws);
        socketNsSids.delete(ws);
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    },
    restore(target: SocketTarget = 'room') {
      if (target === 'room' || target === 'all') droppedRoom = false;
      if (target === 'live' || target === 'all') droppedLive = false;
    },
    say(body, sender = fixtureOtherUser, clientMessageId: string | null = null) {
      msgCounter += 1;
      const message = {
        id: `msg-say-${msgCounter}`,
        questionId: null,
        roomId: fixtureSnapshot.roomId,
        sessionId: fixtureSnapshot.sessionId ?? 'session-1',
        body,
        createdAt: nextIsoTimestamp(),
        senderUserId: sender.id,
        senderName: sender.displayName,
        senderAvatarUrl: sender.avatarUrl,
        messageType: 'text' as const,
        clientMessageId,
      };
      currentMessages.push({ ...message, reactions: [] });
      broadcast('chat:new', message);
    },
    emit(event, payload, target: SocketTarget = 'room') {
      broadcast(event, payload, target);
    },
    sendAchievement(achievement) {
      broadcast('achievement:unlocked', achievement, 'live');
    },
    setChatAckMode(mode, refusal) {
      chatAckMode = mode;
      if (refusal) {
        chatRefusal = refusal;
      }
    },
    getJoinCount() {
      return joinCount;
    },
    getConnectionCount(target: SocketTarget = 'room') {
      if (target === 'live') return liveConnectionCount;
      if (target === 'all') return roomConnectionCount + liveConnectionCount;
      return roomConnectionCount;
    },
    getOpenCount(target: SocketTarget = 'all') {
      let count = 0;
      for (const ws of activeSockets) {
        if (matchesTarget(ws, target)) count += 1;
      }
      return count;
    },
    getMessages() {
      return currentMessages.map((m) => ({ ...m, reactions: [...m.reactions] }));
    },
    addMessages(count, prefix = 'Away message') {
      for (let i = 1; i <= count; i++) {
        msgCounter += 1;
        currentMessages.push({
          id: `msg-added-${msgCounter}`,
          questionId: null,
          body: `${prefix} ${i}`,
          messageType: 'text',
          createdAt: nextIsoTimestamp(),
          senderUserId: fixtureOtherUser.id,
          senderName: fixtureOtherUser.displayName,
          senderAvatarUrl: fixtureOtherUser.avatarUrl,
          reactions: [],
        });
      }
    },
    getSentChatPayloads() {
      return [...sentChatPayloads];
    },
    setHallSyncResult(result: HallSyncResult) {
      hallSyncResult = {
        epoch: result.epoch,
        revisions: { ...result.revisions },
      };
    },
  };
}
