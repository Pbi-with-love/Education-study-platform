import type { ClientToServerEvents, PreviewState, ServerToClientEvents } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
import { AppError, type Pipeline } from '../../../platform/pipeline.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import type { RoomServer, RoomSocket } from '../../../platform/socket.ts';
import { entryError, type Access, type Rooms } from '../../rooms/index.ts';
import type { MediaAccess } from '../../media/index.ts';
import type { PresencePorts } from '../services/service.ts';

type Preview = Rooms['previewControl'];
type RoomState = Parameters<Parameters<Preview['inspect']>[1]>[0];
type Watcher = Parameters<ServerToClientEvents['room:watchers']>[0]['watchers'][number];
export type RoomVisit = { release: () => void; revision?: number; inviteCode?: string; mayAttach?: boolean;
  holdId?: string; seatRevision?: number; previewEnabled?: boolean; watchedPublic?: boolean };
type Retry = { socketId: string; visit: RoomVisit; roomId: string; enabled: boolean;
  expires: number; result?: PreviewState };

export function createWatchHandlers({ io, preview, profiles, members, pending, visits, detach, viewers, announceViewers, revoked, media }: {
  io: RoomServer;
  preview: Preview;
  profiles: PresencePorts['publicProfiles'];
  members: (roomId: string) => RoomSocket[];
  pending: (roomId: string) => RoomSocket[];
  visits: WeakMap<RoomSocket, RoomVisit>;
  detach: (socket: RoomSocket) => void;
  viewers: (roomId: string) => number;
  announceViewers: (roomId: string, before: number) => void;
  media?: Pick<MediaAccess, 'preview' | 'previewPending' | 'markPreview'>;
  revoked?: (roomId: string, revision: number) => void | Promise<void>;
}) {
  const projections = new Map<string, { preview: PreviewState; revision: number;
    hostUserId: string; watchers: Watcher[] }>();
  const hostViews = new WeakMap<RoomSocket, number>();
  const retries = new Map<string, Retry>();
  const commands = new Map<string, Promise<PreviewState>>();
  const allow = slidingWindow(20, 10_000);

  function forget(socket: RoomSocket, roomId: string) {
    const last = hostViews.get(socket);
    if (last === undefined) return;
    hostViews.delete(socket);
    socket.emit('room:watchers', { roomId, revision: last + 1, watchers: [] });
  }

  async function project(roomId: string, state: RoomState, tx: Database, replay?: RoomSocket | 'host') {
    const { enabled, revision } = state;
    const revokeMedia = !enabled || !state.isPublic;
    if (revokeMedia) await media?.markPreview(tx, roomId);
    const previewPending = await media?.previewPending(roomId, tx) ?? state.pending;
    const previous = projections.get(roomId);
    const tabs = new Set([...members(roomId), ...pending(roomId)]);
    const before = viewers(roomId);
    let ended = false;
    for (const tab of tabs) {
      const visit = visits.get(tab);
      if (!visit) continue;
      if (!tab.data.isLurker) {
        visit.previewEnabled = enabled;
        continue;
      }
      // Private invite and audited access can end independently of the preview switch.
      if ((enabled && visit.revision === revision) || tab.data.passViewer) {
        if (state.isPublic && !tab.data.passViewer) continue;
        if (tab.data.passViewer || !visit.watchedPublic) {
          const access = await preview.silentAccess(roomId, tab.data.user.id, visit.inviteCode, tx);
          if (visits.get(tab) !== visit || (!access.denial && access.passViewer === !!tab.data.passViewer)) continue;
        }
      }
      visit.mayAttach = false;
      if (tab.data.ready) {
        tab.emit('room:watch-ended', { roomId });
        detach(tab);
        ended = true;
      } else {
        // The final admission check still owns the pending visit and its acknowledgement.
        void tab.leave(roomId);
      }
    }
    announceViewers(roomId, before);
    if (previous && (previous.preview.revision !== revision || previous.preview.pending !== previewPending))
      io.to(roomId).emit('room:preview', { roomId, enabled, revision, pending: previewPending });

    const watching = (tab: RoomSocket) => tab.data.ready && tab.data.isLurker && !tab.data.passViewer;
    const ids = [...new Set(members(roomId).filter(watching).map(tab => tab.data.user.id))].sort();
    const names = await profiles(ids, tx);
    const current = members(roomId).filter(tab => tab.data.ready);
    const active = new Set(current.filter(watching).map(tab => tab.data.user.id));
    const watchers = ids.flatMap(userId => {
      const profile = names.get(userId);
      return active.has(userId) && profile ? [{ userId, displayName: profile.displayName || profile.username }] : [];
    });
    const changed = !previous || previous.hostUserId !== state.hostUserId ||
      watchers.length !== previous.watchers.length || watchers.some(({ userId, displayName }, i) =>
        previous.watchers[i]?.userId !== userId || previous.watchers[i]?.displayName !== displayName);
    const next = (previous?.revision ?? 0) + Number(changed);
    if (current.length) projections.set(roomId, {
      preview: { enabled, revision, pending: previewPending }, revision: next, hostUserId: state.hostUserId, watchers,
    });
    else projections.delete(roomId);

    for (const tab of current) {
      if (tab.data.user.id !== state.hostUserId || tab.data.passViewer) {
        forget(tab, roomId);
      } else if (changed || !hostViews.has(tab) || replay === tab || replay === 'host') {
        hostViews.set(tab, next);
        tab.emit('room:watchers', { roomId, revision: next, watchers });
      }
    }
    return { ended: ended || (previous !== undefined && previous.preview.revision !== revision && revokeMedia), revokeMedia };
  }

  async function reconcile(roomId: string, replay?: RoomSocket | 'host') {
    try {
      const change = await preview.inspect(roomId, async (state, tx) =>
        ({ ...await project(roomId, state, tx, replay), revision: state.revision }));
      if (change.revokeMedia) void media?.preview(roomId);
      if (change.ended) await revoked?.(roomId, change.revision);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'ROOM_CLOSED') throw error;
      projections.delete(roomId);
    }
  }

  function register(tab: RoomSocket, pipe: Pipeline<Access>) {
    type Command = Parameters<ClientToServerEvents['room:preview:set']>[0];
    const command = async ({ roomId, requestId, enabled }: Command) => {
      const visit = visits.get(tab);
      if (!visit || !tab.data.ready) throw new AppError('NOT_IN_ROOM');
      const now = Date.now();
      for (const [id, request] of retries) {
        if (request.expires > now) break;
        retries.delete(id);
      }
      const cached = retries.get(requestId);
      if (cached && (cached.socketId !== tab.id || cached.visit !== visit || cached.roomId !== roomId ||
        cached.enabled !== enabled || !cached.result)) throw new AppError('INVALID_STATE', 'Request ID already in use.', 409);
      if (!cached && retries.size >= 4096) throw new AppError('RATE_LIMITED');
      const request = cached ?? { socketId: tab.id, visit, roomId, enabled, expires: now + 120_000 };
      retries.set(requestId, request);
      const run = async () => {
        if (!tab.connected || visits.get(tab) !== visit) throw new AppError('NOT_IN_ROOM');
        const endsOwnVisit = !enabled && tab.data.isLurker && !tab.data.passViewer;
        const result = await preview.set(roomId, tab.data.user.id, enabled, cached?.result);
        request.result = result;
        const revocation = !enabled ? media?.preview(roomId) : undefined;
        await reconcile(roomId);
        await revocation;
        const current = visits.get(tab);
        if (!tab.connected || (current !== visit && !(endsOwnVisit && !current))) throw new AppError('NOT_IN_ROOM');
        return { ...result, pending: await media?.previewPending(roomId) ?? result.pending };
      };
      const previous = commands.get(roomId);
      const pending = previous ? previous.then(run, run) : run();
      commands.set(roomId, pending);
      try {
        return await pending;
      } catch (error) {
        if (!request.result) retries.delete(requestId);
        throw error;
      } finally {
        if (commands.get(roomId) === pending) commands.delete(roomId);
      }
    };
    pipe.on('room:preview:set', 'host', command, allow);
  }

  return {
    register, reconcile, forget,
    async refresh() {
      const rooms = new Set([...projections.keys(), ...Array.from(io.sockets.sockets.values(),
        tab => tab.data.roomId).filter((id): id is string => !!id)]);
      for (const roomId of rooms) await reconcile(roomId);
    },
    async verify(tab: RoomSocket, roomId: string, visit: RoomVisit, state: RoomState, tx: Database) {
      const { passViewer, denial } = await preview.silentAccess(roomId, tab.data.user.id, visit.inviteCode, tx);
      if (denial) throw entryError(denial);
      visit.watchedPublic ??= state.isPublic;
      if (!passViewer && (state.revision !== visit.revision || visit.mayAttach === false ||
        (visit.watchedPublic && !state.isPublic)))
        throw new AppError('INVALID_STATE', 'Preview changed while joining.', 409);
      return passViewer;
    },
  };
}
