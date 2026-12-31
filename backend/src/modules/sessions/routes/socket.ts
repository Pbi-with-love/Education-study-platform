import { describeError, type Logger } from '../../../platform/logger.ts';
import type { Database } from '../../../platform/db.ts';
import type { Participant, RoomSnapshot, ServerToClientEvents, StudyPresence } from '@nexus/contracts';
import { AppError, type Pipeline } from '../../../platform/pipeline.ts';
import type { RoomSocket, RoomServer } from '../../../platform/socket.ts';
import type { Departure, QuestionPorts, SessionService } from '../services/service.ts';
import type { MediaAccess } from '../../media/index.ts';
import type { Access } from '../../rooms/index.ts';
import { defaultAvatarUrl } from '../../identity/index.ts';
import type { createGoalService } from '../services/goals.ts';
import type { createPomodoroService } from '../services/pomodoro.ts';
import { groupTiles } from '../policies/tiles.ts';
import { createWatchHandlers, type RoomVisit } from './watch.socket.ts';
import type { createAdmission } from '../services/admission.ts';

type ReplayEvent = 'message:deleted' | 'question:deleted' | 'goal:updated' | 'question:updated' | 'question:mine' | 'session:ended';
type Change = { [K in ReplayEvent]: [K, Parameters<ServerToClientEvents[K]>[0]] }[ReplayEvent];

type HandlerDeps = {
  io: RoomServer;
  pipe: Pipeline<Access>;
  pomodoro: ReturnType<typeof createPomodoroService>;
};

function clearRoom(socket: RoomSocket) {
  if (socket.data.roomId) void socket.leave(socket.data.roomId);
  Object.assign(socket.data, {
    roomId: null, sessionId: null, isLurker: false, passViewer: false, participant: undefined, ready: false, roomVisit: undefined,
  });
}

export function createSocketHandlers(
  io: RoomServer,
  sessions: Pick<SessionService, 'recheckSocketMember'> &
    { socketRoom: (...args: Parameters<SessionService['socketRoom']>) =>
      Promise<Pick<Awaited<ReturnType<SessionService['socketRoom']>>, 'roomId' | 'sessionId'> &
        { revision?: number; passViewer?: boolean }> } &
    { roomQuestions?: QuestionPorts['roomQuestions'] } &
    Partial<ReturnType<typeof createGoalService>> & Partial<Pick<SessionService, 'confirm' | 'leave' | 'roster' | 'messages' | 'controls'>>,
  pomodoro: HandlerDeps['pomodoro'], logger?: Logger,
  watchDeps?: Pick<Parameters<typeof createWatchHandlers>[0], 'preview' | 'profiles' | 'revoked'> &
    { claim: ReturnType<typeof createAdmission>;
      media?: Pick<MediaAccess, 'onTabLeft' | 'userLeft' | 'preview' | 'previewPending' | 'markPreview' | 'close' | 'flags' | 'replay'> },
) {
  const visits = new WeakMap<RoomSocket, RoomVisit>();
  const watchTraces = new WeakSet<RoomSocket>();
  const registering = new Map<string, { socket: RoomSocket; roomId: string; visit: RoomVisit }>();
  const watch = watchDeps && createWatchHandlers({
    ...watchDeps, io, members, pending, visits, detach, viewers, announceViewers,
  });

  // The local adapter emits before a new membership can receive a broadcast.
  if (watch) io?.sockets.adapter.on('join-room', (roomId: string, socketId: string) => {
    const entry = registering.get(socketId);
    if (entry?.roomId === roomId &&
        (!entry.socket.connected || visits.get(entry.socket) !== entry.visit || !entry.visit.mayAttach))
      void io.sockets.adapter.del(socketId, roomId);
  });

  function pending(roomId: string) {
    return [...registering.values()]
      .filter(entry => entry.roomId === roomId && !entry.socket.data.ready)
      .map(entry => entry.socket);
  }

  function detach(socket: RoomSocket, release = true, notifyMedia = true) {
    const roomId = socket.data.roomId;
    const visit = visits.get(socket);
    if (roomId) watch?.forget(socket, roomId);
    visits.delete(socket);
    clearRoom(socket);
    if (notifyMedia) watchDeps?.media?.onTabLeft(socket);
    if (release) visit?.release();
    else return visit?.release;
  }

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
    return members(roomId).filter((s) => s.data.ready).map(socket => {
      const { participant, user } = socket.data;
      if (!participant) return { userId: user.id };
      return { ...participant, ...watchDeps?.media?.flags(socket, participant, false) };
    });
  }

  async function controller(roomId: string, tx?: Database) {
    const resolve = await sessions.controls!([roomId], tx);
    return resolve(roomId, tabs(roomId));
  }

  function publish(roomId: string, controllerUserId: string | null) {
    io.to(roomId).emit('room:controller', { roomId, controllerUserId });
  }

  async function refresh(roomId: string) {
    if (members(roomId).length) publish(roomId, await controller(roomId));
  }

  async function refreshAll() {
    const ids = new Set<string>();
    for (const { data } of io.sockets.sockets.values())
      if (data.ready && data.roomId) ids.add(data.roomId);
    if (!ids.size) return;
    const resolve = await sessions.controls!([...ids]);
    for (const id of ids) publish(id, resolve(id, tabs(id)));
  }

  function connected(roomId: string) {
    const people = new Map<string, Participant>();
    for (const tab of tabs(roomId)) if ('socketId' in tab) people.set(tab.userId, tab);
    return [...people.values()];
  }

  // In the room now as a viewer, on their own right: an admin's pass gives no right to write.
  function watching(roomId: string, userId: string) {
    return members(roomId).some(({ data }) =>
      data.ready && data.isLurker && !data.passViewer && data.user.id === userId);
  }

  function updateWatch(roomId: string) {
    return watch?.reconcile(roomId);
  }

  function viewers(roomId: string) {
    return groupTiles(tabs(roomId), [], new Map()).viewerCount;
  }

  function announceViewers(roomId: string, before: number) {
    const count = viewers(roomId);
    if (count === before) return false;
    io.to(roomId).emit('room:viewers', { roomId, count });
    return true;
  }

  function announce(roomId: string, closed: Departure) {
    if (closed.ended) watchDeps?.media?.close(roomId, closed.sessionId);
    for (const userId of closed.users) watchDeps?.media?.userLeft(roomId, userId);
    if (closed.ended && closed.sessionId) io.to(roomId).emit('session:ended', { roomId, sessionId: closed.sessionId });
    for (const userId of closed.users) io.to(roomId).emit('participant:left', { roomId, userId });
    if (closed.timerEnded) io.to(roomId).emit('pomodoro:ended', { roomId, ...closed.timerEnded });
    if (closed.resetPhase) io.to(roomId).emit('room:phase:changed', { roomId, phase: 'PROBLEM' });
  }

  function announceClosed(roomId: string, closedByUserId: string | null, closed: Departure) {
    watchDeps?.media?.close(roomId);
    if (closed.timerEnded?.cycleType)
      io.to(roomId).emit('pomodoro:ended', { roomId, cycleType: closed.timerEnded.cycleType });
    io.to(roomId).emit('room:closed', {
      roomId, closedByUserId, message: closedByUserId ? 'The room host has closed this room.' : 'An admin has closed this room.',
    });
    for (const socket of new Set([...members(roomId), ...pending(roomId)])) {
      socket.data.closed = true;
      detach(socket);
    }
    void updateWatch(roomId)?.catch(error => logger?.error({ err: describeError(error) }, '[room:watch]'));
  }

  function legacyLeft(roomId: string, socketId: string) {
    io.to(roomId).emit('room:presence', { roomId, participants: connected(roomId) });
    io.to(roomId).emit('room:user-left', { roomId, socketId });
  }

  function removeSockets(roomId: string, userId: string, reason: 'kicked' | 'banned' | 'left_group' | null, closed: Departure) {
    const before = viewers(roomId);
    const removed: string[] = [];
    for (const socket of new Set([...members(roomId), ...pending(roomId)])) {
      if (socket.data.user.id !== userId) continue;
      if (reason) socket.emit('member:removed', { roomId, userId, reason });
      if (socket.data.ready && socket.data.participant) removed.push(socket.id);
      detach(socket, true, false);
    }
    watchDeps?.media?.userLeft(roomId, userId);
    for (const id of removed) legacyLeft(roomId, id);
    announceViewers(roomId, before);
    announce(roomId, closed);
    void Promise.all([updateWatch(roomId), refresh(roomId)])
      .catch(error => logger?.error({ err: describeError(error) }, '[room:membership]'));
  }

  async function memberChanged(roomId: string, userId: string) {
    const { stays, roles } = await sessions.roster!(roomId);
    if (!roles.has(userId) || !stays.some((stay) => stay.userId === userId)) return;
    const participant = groupTiles(tabs(roomId), stays, roles).participants.find((p) => p.userId === userId);
    if (participant) io.to(roomId).emit('participant:updated', { roomId, participant });
  }

  async function leave(socket: RoomSocket, drop: boolean) {
    const { roomId, sessionId, participant, user, ready, isLurker, passViewer } = socket.data;
    if (!roomId) return;
    // Include a ready tab already removed by Socket.IO, deduplicated by account.
    const before = ready
      ? groupTiles([...tabs(roomId), participant ?? { userId: user.id }], [], new Map()).viewerCount
      : viewers(roomId);
    const release = detach(socket, drop);
    try {
      if (!ready) return;
      if (participant) legacyLeft(roomId, socket.id);
      if (participant && sessionId) {
        if (drop) await sessions.confirm!(roomId, user.id, sessionId, true);
        else await sessions.leave!(roomId, user.id);
        if (drop || connected(roomId).some((p) => p.userId === user.id))
          await memberChanged(roomId, user.id);
      }
      // The public count may have included a Watch tab before the host list did.
      const countChanged = announceViewers(roomId, before);
      const replay = countChanged && isLurker && !passViewer ? 'host' : undefined;
      await Promise.all([watch?.reconcile(roomId, replay), refresh(roomId)]);
    } finally {
      release?.();
    }
  }

  function registerSocket(socket: RoomSocket, pipe: Pipeline<Access>) {
    pipe.on('room:leave', 'viewer', () => leave(socket, false));
    pipe.disconnect(() => leave(socket, true));
    watch?.register(socket, pipe);

    pipe.on('room:join', 'viewer', async ({ roomId, lurk = false, status, studyPresence, inviteCode }, { user }) => {
      if (lurk || socket.data.isLurker) watchTraces.add(socket);
      else watchTraces.delete(socket);
      const repeated = socket.data.ready;
      if (socket.data.roomId && (socket.data.roomId !== roomId || !!socket.data.isLurker !== lurk))
        throw new AppError('INVALID_STATE', 'Leave your current room and role before joining another.', 409);
      const existing = visits.get(socket);
      const visit = existing ?? { release: watchDeps?.claim(user.id, roomId, lurk) ?? (() => {}) };
      visits.set(socket, visit);
      socket.data.roomVisit = visit;
      visit.inviteCode = inviteCode;
      const ensureVisit = (expectedRoom: string | null = roomId) => {
        if (!socket.connected || socket.data.revoked || visits.get(socket) !== visit ||
            (expectedRoom && socket.data.roomId !== expectedRoom))
          throw new AppError(socket.data.closed ? 'ROOM_CLOSED' : 'NOT_IN_ROOM');
      };
      let attached: Promise<void> | undefined;
      try {
        const entry = await sessions.socketRoom(roomId, user.id, lurk, inviteCode);
        ensureVisit(null);
        visit.revision ??= entry.revision;
        const { sessionId, passViewer } = entry;
        Object.assign(socket.data, { roomId, sessionId, isLurker: lurk, passViewer, closed: false });
        if (lurk && watchDeps && watch) {
          const initialPass = await sessions.recheckSocketMember(roomId, user.id, true, inviteCode);
          ensureVisit();
          socket.data.passViewer = !!initialPass;
          if (!repeated) {
            await watchDeps.preview.inspect(roomId, async (preview, tx) => {
              const pass = await watch.verify(socket, roomId, visit, preview, tx);
              ensureVisit();
              socket.data.passViewer = pass;
              visit.mayAttach = true;
              registering.set(socket.id, { socket, roomId, visit });
              attached = Promise.resolve(socket.join(roomId));
              // The revision lock protects synchronous enrollment. Adapter completion can outlive it.
              void attached.catch(() => {});
            });
            ensureVisit();
            await attached;
            ensureVisit();
          }
        } else {
          if (!repeated) await socket.join(roomId);
          ensureVisit();
          const pass = await sessions.recheckSocketMember(roomId, user.id, lurk, inviteCode);
          ensureVisit();
          socket.data.passViewer = !!pass;
        }
        let seen = false;
        if (!lurk) {
          socket.data.participant ??= {
            socketId: socket.id, userId: user.id, username: user.username, displayName: user.display_name,
            avatarUrl: user.avatar_url || defaultAvatarUrl(user.id), headline: user.headline, level: user.level,
            isMicOn: false, isCameraOn: false,
            isScreenSharing: false, status: 'reading',
          };
          let confirmed = await sessions.confirm!(roomId, user.id, entry.sessionId!);
          ensureVisit();
          if (!confirmed) {
            const retry = await sessions.socketRoom(roomId, user.id);
            ensureVisit();
            socket.data.sessionId = retry.sessionId;
            confirmed = await sessions.confirm!(roomId, user.id, retry.sessionId!);
            ensureVisit();
            if (!confirmed) throw new AppError('ROOM_CLOSED');
          }
          seen = confirmed.seen;
        }
        // Replay state changes that overtake the final bounded snapshot read.
        const captured = new Map<string, Change>();
        const changed = (...change: Change) => {
          const [event, payload] = change;
          let key: string;
          switch (event) {
            case 'goal:updated': key = event + payload.userId; break;
            case 'message:deleted': key = event + payload.messageId; break;
            case 'question:deleted': key = 'question:updated' + payload.questionId; break;
            case 'question:updated': key = event + payload.question.id; break;
            case 'question:mine': key = event; break;
            case 'session:ended':
              // Earlier end notices stay: the snapshot may be of any session that ended during this read.
              for (const [k, [name]] of captured) if (name !== 'session:ended' && name !== 'message:deleted') captured.delete(k);
              key = event + payload.sessionId;
              break;
            default: return;
          }
          // Replacing a key alone would preserve its first arrival position.
          captured.delete(key);
          captured.set(key, change);
        };
        socket.onAnyOutgoing(changed);
        const read = async () => {
          captured.clear();
          const [roster, messages] = await Promise.all([
            sessions.roster!(roomId), sessions.messages!(roomId),
          ]);
          const [state, resolve, goals, questions] = await Promise.all([
            pomodoro.snapshot(roomId), sessions.controls!([roomId]), roster.sessionId ? sessions.goalsOf!(roster.sessionId) : [],
            roster.sessionId ? sessions.roomQuestions!(roster.sessionId, user.id)
              : { questions: [], myQuestions: { askedIds: [], votedIds: [] } },
          ]);
          return { roster, messages, state, resolve, goals, questions };
        };
        try {
          let result;
          let reads = 0;
          do {
            result = await read();
            reads++;
            ensureVisit();
          } while (captured.size && reads < 3);
          const { roster, messages, state, resolve, goals, questions } = result;
          const finish = (previewEnabled: boolean, previewRevision: number, previewPending: boolean) => {
            socket.offAnyOutgoing(changed);
            const before = viewers(roomId);
            socket.data.sessionId = roster.sessionId;
            if (!lurk) {
              const peer = members(roomId).find(({ id, data }) =>
                id !== socket.id && data.ready && !data.isLurker && data.sessionId === roster.sessionId &&
                data.participant?.userId === user.id,
              )?.data.participant;
              const own = repeated ? socket.data.participant : undefined;
              // A live peer's missing studyPresence is itself authoritative.
              setStatus(roomId, user.id,
                peer ? peer.status : status ?? own?.status ?? 'reading',
                peer ? peer.studyPresence : studyPresence ?? own?.studyPresence,
                roster.sessionId,
              );
            }
            socket.data.ready = true;
            announceViewers(roomId, before);
            const live = groupTiles(tabs(roomId), roster.stays, roster.roles);
            const participants = live.participants.map(participant => ({
              ...participant, ...watchDeps?.media?.flags(socket, participant),
            }));
            const snapshot: RoomSnapshot = {
              roomId, sessionId: roster.sessionId, groupId: roster.groupId, isLurker: lurk, ...live, participants,
              previewEnabled, previewRevision, previewPending, ...state, messages, goals, ...questions, controllerUserId: resolve(roomId, tabs(roomId)),
            };
            const connectedParticipants = connected(roomId);
            socket.emit('room:snapshot', snapshot);
            watchDeps?.media?.replay(socket);
            for (const [event, payload] of captured.values()) {
              if (event === 'session:ended' && payload.sessionId !== snapshot.sessionId) continue;
              socket.emit(event as keyof ServerToClientEvents, payload as never);
            }
            socket.emit('room:joined', {
              roomId, sessionId: roster.sessionId!, isLurker: lurk, selfSocketId: socket.id,
              participants: connectedParticipants.filter((p) => p.userId !== user.id)
                .map(p => ({ ...p, ...watchDeps?.media?.flags(socket, p) })),
              phase: snapshot.phase, pomodoroState: snapshot.timer,
            });
            if (!lurk && (!repeated || status || studyPresence)) {
              const participant = live.participants.find((p) => p.userId === user.id)!;
              if (seen) io.to(roomId).emit('participant:updated', { roomId, participant });
              else socket.to(roomId).emit('participant:joined', { roomId, participant });
              if (!repeated) {
                socket.to(roomId).emit('room:user-joined', { roomId, participant: socket.data.participant! });
                io.to(roomId).emit('room:presence', { roomId, participants: connectedParticipants });
              }
            }
            publish(roomId, snapshot.controllerUserId);
            return snapshot;
          };
          if (!watchDeps || !watch) return finish(true, 0, false);
          const snapshot = await watchDeps.preview.inspect(roomId, async (preview, tx) => {
            const pass = lurk ? await watch.verify(socket, roomId, visit, preview, tx) : false;
            ensureVisit();
            socket.data.passViewer = pass;
            return finish(preview.enabled, preview.revision, preview.pending);
          });
          ensureVisit();
          await watch.reconcile(roomId, socket);
          ensureVisit();
          return snapshot;
        } finally {
          socket.offAnyOutgoing(changed);
        }
      } catch (error) {
        // A ready disconnected Watch tab still needs its queued departure to publish the count.
        const draining = socket.data.ready && !socket.connected && (lurk || !socket.data.revoked);
        if (visits.get(socket) === visit && !draining) {
          const wasReady = socket.data.ready;
          const before = wasReady ? viewers(roomId) : 0;
          detach(socket);
          if (wasReady) {
            announceViewers(roomId, before);
            await updateWatch(roomId);
          }
        }
        throw error;
      } finally {
        if (registering.get(socket.id)?.visit === visit) {
          await attached?.catch(() => {});
          if (registering.get(socket.id)?.visit === visit) registering.delete(socket.id);
        }
      }
    });

    pipe.on('goal:set', 'member', async (input, { roomId, sessionId, user }) => {
      const userId = user.id;
      const goals = await sessions.setGoals!({ roomId, sessionId, userId }, input.goals);
      io.to(roomId).emit('goal:updated', { roomId, userId, goals });
    });
    pipe.on('goal:toggle', 'member', async ({ goalId, done }, { roomId, sessionId, user }) => {
      const userId = user.id;
      const goals = await sessions.toggleGoal!({ roomId, sessionId, userId }, goalId, done);
      if (goals) io.to(roomId).emit('goal:updated', { roomId, userId, goals });
    });
    pipe.on('room:phase:set', 'controller', async ({ phase }, { roomId }) => {
      await pomodoro.setPhase(roomId, phase);
      io.to(roomId).emit('room:phase:changed', { roomId, phase });
    });
    pipe.on('participant:status', 'member', async ({ status, studyPresence }, { roomId, user }) => {
      const legacyStatus = setStatus(roomId, user.id, status, studyPresence);
      io.to(roomId).emit('participant:status', { roomId, socketId: socket.id, userId: user.id, status: legacyStatus });
      await memberChanged(roomId, user.id);
    });
    registerPomodoro({ pipe, io, pomodoro });
  }

  function setStatus(roomId: string, userId: string, status: Participant['status'],
    studyPresence?: StudyPresence, sessionId?: string | null,
  ) {
    const legacyStatus = !studyPresence ? status : studyPresence.availability === 'need_help' ? 'stuck'
      : studyPresence.activity === 'Coding' ? 'coding' : 'reading';
    for (const { data } of members(roomId)) {
      const { participant } = data;
      if (participant?.userId !== userId || (sessionId !== undefined && data.sessionId !== sessionId)) continue;
      participant.status = legacyStatus;
      if (studyPresence) participant.studyPresence = studyPresence;
      else delete participant.studyPresence;
    }
    return legacyStatus;
  }

  return {
    confirmWatchPreview(roomId: string) {
      void updateWatch(roomId)?.catch(error => logger?.error({ err: describeError(error) }, '[room:watch]'));
    },
    registerSocket, watching, visible, announce, removeSockets, announceClosed, controller, refreshAll,
    reconcileWatch: updateWatch,
    isWatchTrace: (socket: RoomSocket) => watchTraces.has(socket),
    refreshWatch: async () => { await watch?.refresh(); },
    async memberChanged(roomId: string, userId: string) {
      await memberChanged(roomId, userId);
      await Promise.all([updateWatch(roomId), refresh(roomId)]);
    },
    async timer() {
      for (const row of await pomodoro.complete())
        io.to(row.room_id).emit('pomodoro:ended', { roomId: row.room_id, cycleType: row.cycle_type });
    },
    rhythm: pomodoro.rhythm,
  };
}

function registerPomodoro({ io, pipe, pomodoro }: HandlerDeps) {
  for (const action of ['start', 'pause', 'resume', 'cancel'] as const) {
    const event = `pomodoro:${action}` as const;
    pipe.on(event, 'controller', async (payload, { roomId, user, isLurker, sessionId }) => {
      const state = await pomodoro.command(action, user.id, { ...payload, roomId }, isLurker ? null : sessionId);
      if (state) io.to(roomId).emit('pomodoro:sync', state);
      else io.to(roomId).emit('pomodoro:ended', { roomId });
    });
  }
}
