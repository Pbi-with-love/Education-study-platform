import type { Participant, RoomSnapshot } from '@nexus/contracts';
import { AppError, type Pipeline } from '../../platform/pipeline.ts';
import type { RoomSocket, RoomServer } from '../../platform/socket.ts';
import type { SessionService } from './service.ts';
import type { Access, ClosedStays } from '../rooms/index.ts';
import { defaultAvatarUrl } from '../identity/index.ts';
import { createRoomStore, type RoomStore } from './roomStore.ts';
import type { createPomodoroService } from './pomodoro.ts';
import { registerSignaling } from './signaling.socket.ts';
import { groupTiles } from './tiles.ts';

type HandlerDeps = {
  io: RoomServer;
  store: RoomStore;
  pipe: Pipeline<Access>;
  pomodoro: ReturnType<typeof createPomodoroService>;
};

function detach(socket: RoomSocket) {
  if (socket.data.roomId) void socket.leave(socket.data.roomId);
  Object.assign(socket.data, {
    roomId: null, sessionId: null, isLurker: false, participant: undefined, ready: false,
  });
}

export function createSocketHandlers(
  io: RoomServer,
  sessions: Pick<SessionService, 'socketRoom' | 'recheckSocketMember'> &
    Partial<Pick<SessionService, 'confirm' | 'leave' | 'roster' | 'messages'>>,
  pomodoro: HandlerDeps['pomodoro'],
) {
  const store = createRoomStore();

  function members(roomId: string) {
    // shortcut: one server process, store a join time when a second one runs.
    const sockets: RoomSocket[] = [];
    for (const id of io.sockets.adapter.rooms.get(roomId) ?? []) {
      const socket = io.sockets.sockets.get(id);
      if (socket?.data.roomId === roomId) sockets.push(socket);
    }
    return sockets;
  }

  function visible(roomId?: string) {
    const sockets = roomId ? members(roomId) : [...io.sockets.sockets.values()];
    return sockets.flatMap(({ data }) =>
      data.sessionId && data.participant && (data.ready || roomId)
        ? [{ sessionId: data.sessionId, userId: data.user.id }] : []);
  }

  function tabs(roomId: string) {
    return members(roomId).filter((s) => s.data.ready)
      .map(({ data }) => data.participant ?? { userId: data.user.id });
  }

  function connected(roomId: string) {
    const people = new Map<string, Participant>();
    for (const tab of tabs(roomId)) if ('socketId' in tab) people.set(tab.userId, tab);
    return [...people.values()];
  }

  function viewers(roomId: string) {
    return groupTiles(tabs(roomId), [], new Map()).viewerCount;
  }

  function announceViewers(roomId: string, before: number) {
    const count = viewers(roomId);
    if (count !== before) io.to(roomId).emit('room:viewers', { roomId, count });
  }

  function announce(roomId: string, closed: ClosedStays, archived = false) {
    if (closed.ended || archived) store.cleanupRoom(roomId);
    if (!archived)
      for (const userId of closed.users) io.to(roomId).emit('participant:left', { roomId, userId });
  }

  function announceClosed(roomId: string, closedByUserId: string, closed: ClosedStays) {
    announce(roomId, closed, true);
    io.to(roomId).emit('room:closed', {
      roomId, closedByUserId, message: 'The room host has closed this room.',
    });
    for (const socket of members(roomId)) {
      socket.data.closed = true;
      detach(socket);
    }
  }

  function legacyLeft(roomId: string, socketId: string) {
    io.to(roomId).emit('room:presence', { roomId, participants: connected(roomId) });
    io.to(roomId).emit('room:user-left', { roomId, socketId });
  }

  function removeSockets(roomId: string, userId: string, reason: 'kicked' | 'banned', closed: ClosedStays) {
    const before = viewers(roomId);
    const removed: string[] = [];
    for (const socket of members(roomId)) {
      if (socket.data.user.id !== userId) continue;
      socket.emit('member:removed', { roomId, userId, reason });
      if (socket.data.ready && socket.data.participant) removed.push(socket.id);
      detach(socket);
    }
    for (const id of removed) legacyLeft(roomId, id);
    announceViewers(roomId, before);
    announce(roomId, closed);
  }

  async function memberChanged(roomId: string, userId: string) {
    const { stays, roles } = await sessions.roster!(roomId);
    if (!roles.has(userId) || !stays.some((stay) => stay.userId === userId)) return;
    const participant = groupTiles(tabs(roomId), stays, roles).participants.find((p) => p.userId === userId);
    if (participant) io.to(roomId).emit('participant:updated', { roomId, participant });
  }

  async function leave(socket: RoomSocket, drop: boolean) {
    const { roomId, sessionId, participant, user, ready } = socket.data;
    if (!roomId) return;
    // Socket.IO already removed a disconnected socket from the adapter.
    const before = drop && ready
      ? groupTiles([...tabs(roomId), participant ?? { userId: user.id }], [], new Map()).viewerCount
      : viewers(roomId);
    detach(socket);
    if (!ready) return;
    if (participant) legacyLeft(roomId, socket.id);
    if (participant && sessionId) {
      if (drop) await sessions.confirm!(roomId, user.id, sessionId, true);
      else await sessions.leave!(roomId, user.id);
      if (drop || connected(roomId).some((p) => p.userId === user.id))
        await memberChanged(roomId, user.id);
    }
    announceViewers(roomId, before);
  }

  function registerSocket(socket: RoomSocket, pipe: Pipeline<Access>) {
    pipe.on('room:leave', 'viewer', () => leave(socket, false));
    pipe.disconnect(() => leave(socket, true));

    pipe.on('room:join', 'viewer', async ({ roomId, mediaState, lurk = false, status }, { user }) => {
      if (socket.data.roomId !== roomId || socket.data.isLurker !== lurk) await leave(socket, false);
      const entry = await sessions.socketRoom(roomId, user.id, lurk);
      if (!socket.connected) return;
      const repeated = socket.data.ready;
      const ensureMember = () => {
        if (socket.data.roomId !== roomId)
          throw new AppError(socket.data.closed ? 'ROOM_CLOSED' : 'NOT_IN_ROOM');
      };
      try {
        await socket.join(roomId);
        Object.assign(socket.data, { ...entry, isLurker: lurk, closed: false });
        await sessions.recheckSocketMember(roomId, user.id);
        ensureMember();
        if (!socket.connected) return;
        let seen = false;
        if (!lurk) {
          const previous = connected(roomId).find((p) => p.userId === user.id);
          socket.data.participant ??= {
            socketId: socket.id, userId: user.id, username: user.username, displayName: user.display_name,
            avatarUrl: user.avatar_url || defaultAvatarUrl(user.id), headline: user.headline, level: user.level,
            isMicOn: !!mediaState?.isMicOn, isCameraOn: !!mediaState?.isCameraOn,
            isScreenSharing: !!mediaState?.isScreenSharing, status: status ?? previous?.status ?? 'reading',
          };
          let confirmed = await sessions.confirm!(roomId, user.id, entry.sessionId!);
          ensureMember();
          if (!confirmed) {
            const retry = await sessions.socketRoom(roomId, user.id);
            ensureMember();
            socket.data.sessionId = retry.sessionId;
            confirmed = await sessions.confirm!(roomId, user.id, retry.sessionId!);
            ensureMember();
            if (!confirmed) throw new AppError('ROOM_CLOSED');
          }
          seen = confirmed.seen;
        }
        const [roster, messages] = await Promise.all([
          sessions.roster!(roomId), sessions.messages!(roomId),
        ]);
        ensureMember();
        if (!socket.connected) return;
        const before = viewers(roomId);
        socket.data.ready = true;
        socket.data.sessionId = roster.sessionId;
        if (!lurk && status) setStatus(roomId, user.id, status);
        announceViewers(roomId, before);
        const live = groupTiles(tabs(roomId), roster.stays, roster.roles);
        const snapshot: RoomSnapshot = {
          roomId, sessionId: roster.sessionId, isLurker: lurk, ...live,
          phase: store.getOrCreateMeta(roomId).phase, timer: store.getPomodoroSyncPayload(roomId),
          messages, serverTime: Date.now(),
        };
        const participants = connected(roomId);
        socket.emit('room:snapshot', snapshot);
        socket.emit('room:joined', {
          roomId, sessionId: roster.sessionId!, isLurker: lurk, selfSocketId: socket.id,
          participants: participants.filter((p) => p.userId !== user.id),
          phase: snapshot.phase, pomodoroState: snapshot.timer,
        });
        if (!lurk && (!repeated || status)) {
          const participant = live.participants.find((p) => p.userId === user.id)!;
          if (seen) io.to(roomId).emit('participant:updated', { roomId, participant });
          else socket.to(roomId).emit('participant:joined', { roomId, participant });
          if (!repeated) {
            socket.to(roomId).emit('room:user-joined', { roomId, participant: socket.data.participant! });
            io.to(roomId).emit('room:presence', { roomId, participants });
          }
        }
        return snapshot;
      } catch (error) {
        if (socket.data.roomId === roomId) detach(socket);
        throw error;
      }
    });

    pipe.on('room:phase:set', 'host', ({ phase }, { roomId }) => {
      store.getOrCreateMeta(roomId).phase = phase;
      io.to(roomId).emit('room:phase:changed', { roomId, phase });
    });
    pipe.on('participant:status', 'member', async ({ status }, { roomId, user }) => {
      setStatus(roomId, user.id, status);
      io.to(roomId).emit('participant:status', { roomId, socketId: socket.id, userId: user.id, status });
      await memberChanged(roomId, user.id);
    });
    pipe.on('participant:media', 'member', async ({ isMicOn, isCameraOn }, { roomId, user }) => {
      const participant = socket.data.participant!;
      Object.assign(participant, { isMicOn, isCameraOn });
      io.to(roomId).emit('participant:media', { roomId, participant });
      await memberChanged(roomId, user.id);
    });
    pipe.on('participant:screen-share', 'member', async ({ isScreenSharing }, { roomId, user }) => {
      const participant = socket.data.participant!;
      participant.isScreenSharing = isScreenSharing;
      io.to(roomId).emit('participant:screen-share', { roomId, participant });
      await memberChanged(roomId, user.id);
    });
    registerPomodoro({ pipe, io, store, pomodoro });
    registerSignaling(socket, pipe);
  }

  function setStatus(roomId: string, userId: string, status: Participant['status']) {
    for (const { data } of members(roomId))
      if (data.participant?.userId === userId) data.participant.status = status;
  }

  return {
    registerSocket, visible, announce, removeSockets, memberChanged, announceClosed,
    clearTimers() {
      for (const id of store.roomMeta.keys()) store.cleanupRoom(id);
    },
    phase: (id: string) => store.getOrCreateMeta(id).phase,
  };
}
function registerPomodoro({ io, pipe, store, pomodoro }: HandlerDeps) {
  for (const action of ['start', 'pause', 'resume', 'cancel'] as const) {
    const event = `pomodoro:${action}` as const;
    pipe.on(event, 'host', async (payload, { roomId, sessionId, user }) => {
      // The timer service signals a transition by emitting sync or ended before returning.
      let changed = false;
      await pomodoro[action](store, user.id, { ...payload, roomId, sessionId }, (name, data) => {
        changed = true;
        io.to(roomId).emit(name, data);
      });
      if (!changed) throw new AppError('INVALID_STATE');
    });
  }
}
