import type { Page, WebSocketRoute } from '@playwright/test';
import type {
  LiveParticipant,
  PomodoroState,
  RoomPhase,
  RoomSnapshot,
  UnlockedAchievement,
} from '@nexus/contracts';
import {
  fixtureOtherUser,
  fixtureSnapshot,
  fixtureUser,
} from '../../tests/helpers/fixtures';

export interface FakeSocketIoOptions {
  participants?: LiveParticipant[];
  phase?: RoomPhase;
  timer?: PomodoroState | null;
  controllerUserId?: string | null;
  isLurker?: boolean;
  messages?: RoomSnapshot['messages'];
  sessionId?: string | null;
}

export type ChatAckMode = 'normal' | 'hold' | 'hold-and-save' | 'refuse';

export interface FakeSocketIoController {
  drop: () => void;
  restore: () => void;
  say: (
    body: string,
    sender?: { id: string; displayName: string; avatarUrl: string | null },
  ) => void;
  emit: (event: string, payload: unknown) => void;
  sendAchievement: (achievement: UnlockedAchievement) => void;
  setChatAckMode: (mode: ChatAckMode, refusal?: { code: string; message: string }) => void;
  getJoinCount: () => number;
  getConnectionCount: () => number;
}

const PACKET_RE = /^42(\d*)(\[[\s\S]*\])$/;

export async function installFakeSocketIo(
  page: Page,
  options: FakeSocketIoOptions = {},
): Promise<FakeSocketIoController> {
  let dropped = false;
  let joinCount = 0;
  let connectionCount = 0;
  let msgCounter = 0;
  let chatAckMode: ChatAckMode = 'normal';
  let chatRefusal: { code: string; message: string } = {
    code: 'CHAT_LOCKED',
    message: 'Chat is locked during PROBLEM phase.',
  };
  const activeSockets = new Set<WebSocketRoute>();

  let currentPhase: RoomPhase = options.phase ?? fixtureSnapshot.phase;
  let currentTimer: PomodoroState | null = options.timer ?? fixtureSnapshot.timer;
  const currentParticipants: LiveParticipant[] = (
    options.participants ?? fixtureSnapshot.participants
  ).map((p) => ({ ...p }));
  const currentMessages: RoomSnapshot['messages'] = (
    options.messages ?? fixtureSnapshot.messages
  ).map((m) => ({ ...m, reactions: [...m.reactions] }));

  function broadcast(event: string, payload: unknown) {
    if (dropped) return;
    const frame = `42${JSON.stringify([event, payload])}`;
    for (const ws of activeSockets) {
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
    connectionCount += 1;
    if (dropped) {
      ws.close();
      return;
    }

    activeSockets.add(ws);
    ws.onClose(() => {
      activeSockets.delete(ws);
    });

    // Engine.IO v4 open packet
    ws.send(
      '0{"sid":"e2e-sid-1","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
    );

    ws.onMessage((raw) => {
      if (dropped) return;
      const msg = typeof raw === 'string' ? raw : raw.toString('utf8');

      if (msg === '2') {
        ws.send('3');
        return;
      }

      if (msg.startsWith('40')) {
        ws.send('40{"sid":"e2e-ns-1"}');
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

      if (event === 'room:join') {
        joinCount += 1;
        const snapshot: RoomSnapshot = {
          roomId: (payload.roomId as string) || fixtureSnapshot.roomId,
          sessionId:
            options.sessionId !== undefined
              ? options.sessionId
              : (payload.sessionId as string) || fixtureSnapshot.sessionId,
          isLurker: options.isLurker ?? Boolean(payload.lurk),
          phase: currentPhase,
          timer: currentTimer,
          controllerUserId:
            options.controllerUserId !== undefined
              ? options.controllerUserId
              : fixtureSnapshot.controllerUserId,
          viewerCount: fixtureSnapshot.viewerCount,
          goals: fixtureSnapshot.goals,
          questions: fixtureSnapshot.questions,
          myQuestions: fixtureSnapshot.myQuestions,
          serverTime: Date.now(),
          participants: currentParticipants.map((p) => ({ ...p })),
          messages: currentMessages.map((m) => ({ ...m, reactions: [...m.reactions] })),
        };
        sendAck(ws, ackId, { ok: true, data: snapshot });
        return;
      }

      if (event === 'chat:send') {
        if (chatAckMode === 'hold') {
          return;
        }
        if (chatAckMode === 'refuse') {
          sendAck(ws, ackId, { ok: false, code: chatRefusal.code, message: chatRefusal.message });
          return;
        }
        msgCounter += 1;
        const message = {
          id: `msg-e2e-${msgCounter}`,
          questionId: (payload.questionId as string | null | undefined) ?? null,
          roomId: payload.roomId as string,
          sessionId: payload.sessionId as string,
          body: payload.body as string,
          createdAt: '2026-12-20T10:20:00.000Z',
          senderUserId: fixtureUser.id,
          senderName: fixtureUser.displayName,
          senderAvatarUrl: fixtureUser.avatarUrl,
          messageType: 'text' as const,
          clientMessageId: null,
        };
        currentMessages.push({ ...message, reactions: [] });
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

      sendAck(ws, ackId, { ok: true });
    });
  });

  return {
    drop() {
      dropped = true;
      for (const ws of [...activeSockets]) {
        activeSockets.delete(ws);
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    },
    restore() {
      dropped = false;
    },
    say(body, sender = fixtureOtherUser) {
      msgCounter += 1;
      const message = {
        id: `msg-say-${msgCounter}`,
        questionId: null,
        roomId: fixtureSnapshot.roomId,
        sessionId: fixtureSnapshot.sessionId ?? 'session-1',
        body,
        createdAt: new Date(Date.parse('2026-12-20T10:25:00.000Z') + msgCounter * 1000).toISOString(),
        senderUserId: sender.id,
        senderName: sender.displayName,
        senderAvatarUrl: sender.avatarUrl,
        messageType: 'text' as const,
      };
      currentMessages.push({ ...message, reactions: [] });
      broadcast('chat:new', message);
    },
    emit(event, payload) {
      broadcast(event, payload);
    },
    sendAchievement(achievement) {
      broadcast('achievement:unlocked', achievement);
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
    getConnectionCount() {
      return connectionCount;
    },
  };
}
