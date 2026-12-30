import type { ClientToServerEvents, MediaJoin, MediaLeave } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
import { AppError } from '../../../platform/appError.ts';
import type { RoomSocket } from '../../../platform/socket.ts';
import { sameAdmission, type Admission } from '../policies/access.ts';
import type { createMediaRepository } from '../repositories/rooms.ts';
import type { MediaParticipant, MediaProvider, MediaTarget } from './provider.ts';

type Kind = MediaTarget['kind'];
const kinds = ['main', 'screen'] as const;
const unavailable = () => new AppError('MEDIA_UNAVAILABLE');
class RotationPending extends AppError {
  constructor() {
    super('MEDIA_UNAVAILABLE');
  }
}
export type CheckMediaAccess = (tab: RoomSocket, roomId: string, tx: Database) => Promise<Admission>;

type Lane = { name: string; creating?: Promise<void>; deleting?: Promise<void>; created: boolean };
type Board = {
  roomId: string;
  sessionId: string;
  epoch: number;
  lanes: Map<Kind, Lane>;
  grants: Set<Grant>;
  retiring: Set<Kind>;
  survivors: Set<Grant>;
  removals: Set<Grant>;
  rotation?: Promise<void>;
  closed: boolean;
  previewPending: boolean;
};
type Endpoint = MediaTarget & {
  sid?: string;
  pendingSid?: string;
  expires?: number;
  attempted: boolean;
  renewalGrantId?: string;
};
type Grant = {
  board: Board;
  tab: RoomSocket;
  visit: object;
  admission: Admission;
  id: string;
  epoch: number;
  endpoints: Endpoint[];
  data?: MediaJoin;
  expires?: number;
  removed?: MediaLeave;
  cleaning?: Promise<void>;
};
type Join = Parameters<ClientToServerEvents['media:join']>[0];
type Leave = Parameters<ClientToServerEvents['media:leave']>[0];
type Request = { tab: RoomSocket; fingerprint: string; expires: number; grant?: Grant };

export function createMediaAccess({ repo, provider, checkAccess, previewConfirmed, now, newId }: {
  repo: ReturnType<typeof createMediaRepository>;
  provider?: MediaProvider;
  checkAccess: CheckMediaAccess;
  previewConfirmed: (roomId: string) => void;
  now: () => number;
  newId: () => string;
}) {
  const boards = new Map<string, Board>();
  const byUser = new Map<string, Grant>();
  const requests = new Map<string, Request>();
  const grants = new Map<string, Grant>();
  let previousRooms: ReturnType<typeof repo.names> | undefined;
  const recovery = new Map<string, Promise<void>>();
  let revision = 0;

  function claim(tab: RoomSocket, id: string, fingerprint: string): Request {
    const time = now();
    for (const [key, request] of requests) {
      if (request.expires > time) break;
      requests.delete(key);
    }
    const previous = requests.get(id);
    if (previous && (previous.tab !== tab || previous.fingerprint !== fingerprint))
      throw new AppError('INVALID_STATE', 'Request ID already in use.', 409);
    if (previous) return previous;
    if (requests.size >= 4096) throw new AppError('RATE_LIMITED');
    const request = { tab, fingerprint, expires: time + 120_000 };
    requests.set(id, request);
    return request;
  }

  async function deleteConfirmed(name: string) {
    if (!provider) throw unavailable();
    // A retry can reach a provider which already accepted deletion.
    await provider.deleteRoom(name).catch(() => {});
    if (await provider.roomExists(name)) throw unavailable();
  }

  async function recover(roomId?: string) {
    if (!provider) return;
    const rows = await (previousRooms ??= repo.names().catch(error => {
      previousRooms = undefined;
      throw error;
    }));
    const outstanding = rows.filter(row => !roomId || row.room_id === roomId);
    const results = await Promise.allSettled(outstanding.map(row => {
      const current = recovery.get(row.name);
      if (current) return current;
      const clean = (async () => {
        await deleteConfirmed(row.name);
        await repo.forget([row.name]);
        rows.splice(rows.indexOf(row), 1);
        if (row.preview_revocation) previewConfirmed(row.room_id);
      })().finally(() => recovery.delete(row.name));
      recovery.set(row.name, clean);
      return clean;
    }));
    if (results.some(result => result.status === 'rejected')) throw unavailable();
  }

  function assertTab(tab: RoomSocket, roomId: string, visit = tab.data.roomVisit) {
    if (!visit || !tab.connected || !tab.data.ready || tab.data.revoked || tab.data.roomId !== roomId ||
        visit !== tab.data.roomVisit) throw new AppError('NOT_IN_ROOM');
    if (tab.data.passViewer) throw new AppError('READ_ONLY');
    return visit;
  }

  function current(grant: Grant) {
    return byUser.get(grant.tab.data.user.id) === grant && !grant.removed &&
      grant.board.epoch === grant.epoch && !grant.board.retiring.size && !grant.board.closed;
  }

  function assertGrant(grant: Grant) {
    assertTab(grant.tab, grant.board.roomId, grant.visit);
    if (!current(grant)) throw new AppError('INVALID_STATE', 'This media grant is no longer active.', 409);
  }

  function continuingGrant(grant: Grant, endpoint: Endpoint) {
    const active = byUser.get(grant.tab.data.user.id);
    if (active?.visit !== grant.visit || active.board !== grant.board || active.removed || active.board.closed ||
        !active.endpoints.includes(endpoint) || active.board.retiring.has(endpoint.kind) ||
        active.board.lanes.get(endpoint.kind)?.name !== endpoint.room) return;
    return active;
  }

  function assertAccess(grant: Grant, endpoint?: Endpoint) {
    if (!endpoint) return assertGrant(grant);
    assertTab(grant.tab, grant.board.roomId, grant.visit);
    if (continuingGrant(grant, endpoint) !== grant) throw unavailable();
  }

  function check(grant: Grant, endpoint?: Endpoint) {
    return repo.transaction(async (store, tx) => {
      assertAccess(grant, endpoint);
      const access = await checkAccess(grant.tab, grant.board.roomId, tx);
      const ids = (endpoint ? [endpoint] : grant.endpoints).map(value => value.identity);
      if (await store.pending(grant.board.roomId, endpoint?.kind)) throw new RotationPending();
      if (!sameAdmission(grant.admission, access) || await store.pendingParticipants(ids)) throw unavailable();
      assertAccess(grant, endpoint);
    });
  }

  async function allocate(tab: RoomSocket, roomId: string, visit: object) {
    let tentative: Grant | undefined;
    return repo.transaction(async (store, tx) => {
      const admission = await checkAccess(tab, roomId, tx);
      if (await store.pending(roomId)) throw unavailable();
      assertTab(tab, roomId, visit);
      const active = byUser.get(tab.data.user.id);
      if (active) {
        if (active.tab !== tab) throw new AppError('MEDIA_IN_USE');
        if (active.visit !== visit || active.removed || !sameAdmission(active.admission, admission)) throw unavailable();
        if (current(active)) return active;
      }
      let board = boards.get(roomId);
      if (board && (board.closed || board.retiring.size || board.removals.size ||
        board.sessionId !== admission.sessionId)) throw unavailable();
      if (!board) {
        board = { roomId, sessionId: admission.sessionId, epoch: await store.advance(admission.sessionId),
          lanes: new Map(), grants: new Set(), retiring: new Set(), survivors: new Set(), removals: new Set(), closed: false, previewPending: false };
      }

      const needed: readonly Kind[] = admission.role === 'watch' ? ['main'] : kinds;
      const reserved = new Map<Kind, Lane>();
      for (const kind of needed) {
        if (board.lanes.has(kind)) continue;
        const name = newId();
        await store.reserve(roomId, admission.sessionId, kind, name);
        reserved.set(kind, { name, created: false });
      }
      assertTab(tab, roomId, visit);
      if (board.closed || board.retiring.size || board.removals.size) throw unavailable();
      const carried = active?.endpoints ?? [];
      if (carried.length && await store.pendingParticipants(carried.map(endpoint => endpoint.identity))) throw unavailable();
      const endpoints = needed.map(kind => {
        const room = (reserved.get(kind) ?? board.lanes.get(kind))!.name;
        return carried.find(endpoint => endpoint.kind === kind && endpoint.room === room) ?? {
          room, kind, identity: newId(), role: admission.role === 'watch' ? 'watch' : 'seated', attempted: false,
        } satisfies Endpoint;
      });
      const grant: Grant = { board, tab, visit, admission, id: newId(), epoch: board.epoch, endpoints };
      await store.reserveParticipants(endpoints.filter(endpoint => !carried.includes(endpoint)));
      assertTab(tab, roomId, visit);
      if (board.closed || board.retiring.size || board.removals.size || (active && active.removed)) throw unavailable();
      for (const [kind, lane] of reserved) board.lanes.set(kind, lane);
      // A fresh grant owns one replacement admission; historical permission attempts still require room deletion.
      for (const endpoint of endpoints) if (carried.includes(endpoint)) endpoint.renewalGrantId = grant.id;
      if (active) stop(active, 'stopped', false);
      boards.set(roomId, board);
      byUser.set(tab.data.user.id, grant);
      board.grants.add(grant);
      grants.set(grant.id, grant);
      tentative = grant;
      return grant;
    }).catch(error => {
      if (tentative) void rotate(tentative.board, tentative.endpoints.map(endpoint => endpoint.kind), tab.data.user.id);
      throw error;
    });
  }

  async function prepare(grant: Grant) {
    try {
      await check(grant);
      await Promise.all(grant.endpoints.map(endpoint => {
        const lane = grant.board.lanes.get(endpoint.kind)!;
        if (lane.created) return;
        return lane.creating ??= provider!.createRoom(lane.name).then(() => { lane.created = true; });
      }));
      await check(grant);
      const [main, screen] = await Promise.all(grant.endpoints.map(
        ({ room, kind, identity, role }) => provider!.issueJoinCredential({ room, kind, identity, role })));
      await check(grant);
      assertGrant(grant);
      const expires = Math.min(Date.parse(main.expiresAt), screen ? Date.parse(screen.expiresAt) : Infinity);
      if (!Number.isFinite(expires) || expires <= now()) throw unavailable();
      grant.endpoints[0].expires = Date.parse(main.expiresAt);
      if (screen) grant.endpoints[1].expires = Date.parse(screen.expiresAt);
      grant.expires = expires;
      return grant.data = { ...main, ...(screen && { screen }), grantId: grant.id, mediaEpoch: grant.epoch };
    } catch (error) {
      if (current(grant)) {
        const failed = grant.endpoints.filter(endpoint => !grant.board.lanes.get(endpoint.kind)?.created);
        if (failed.length) void rotate(grant.board, failed.map(endpoint => endpoint.kind), grant.tab.data.user.id);
        else void cancel(grant);
      }
      throw error instanceof AppError ? error : unavailable();
    }
  }

  async function join(tab: RoomSocket, { roomId, requestId }: Join) {
    const visit = assertTab(tab, roomId);
    const request = claim(tab, requestId, 'join:' + roomId);
    if (!provider) throw unavailable();
    await recover(roomId).catch(() => { throw unavailable(); });
    assertTab(tab, roomId, visit);

    let grant = request.grant;
    if (!grant) {
      grant = await allocate(tab, roomId, visit);
      request.grant = grant;
    }
    if (grant.visit !== visit) throw new AppError('INVALID_STATE');
    assertGrant(grant);
    if (grant.expires !== undefined && grant.expires <= now()) {
      if (!grant.endpoints.some(endpoint => endpoint.sid)) void cancel(grant);
      throw new AppError('INVALID_STATE', 'Media grant expired.', 409);
    }
    const data = grant.data ?? await prepare(grant);
    await check(grant);
    assertGrant(grant);
    if (Date.parse(data.expiresAt) <= now()) throw new AppError('INVALID_STATE', 'Media grant expired.', 409);
    return data;
  }

  function payload(grant: Grant) {
    return { roomId: grant.board.roomId, grantId: grant.id, mediaEpoch: grant.epoch };
  }

  function stop(grant: Grant, status: MediaLeave['status'], notify = true) {
    if (grant.removed?.status === status) return;
    grant.removed = { status, revision: ++revision };
    if (notify && grant.expires !== undefined) grant.tab.emit('media:revoked', { ...payload(grant), pending: status === 'pending' });
    if (status === 'pending') return;
    grant.data = undefined;
    if (byUser.get(grant.tab.data.user.id) === grant) byUser.delete(grant.tab.data.user.id);
    grant.board.grants.delete(grant);
    grant.board.removals.delete(grant);
  }

  async function removeConfirmed({ room, identity }: MediaTarget) {
    if (!provider) throw unavailable();
    await provider.removeParticipant(room, identity).catch(() => {});
    if (!(await provider.roomExists(room))) return;
    if ((await provider.listParticipants(room)).some(participant => participant.identity === identity)) throw unavailable();
  }

  function cleanGrant(grant: Grant) {
    return grant.cleaning ??= (async () => {
      try {
        const ids = grant.endpoints.map(endpoint => endpoint.identity);
        const marking = repo.markParticipants(ids);
        const results = await Promise.allSettled([marking, ...grant.endpoints.map(removeConfirmed)]);
        if (results.some(result => result.status === 'rejected')) return;
        await repo.forgetParticipants(ids);
        if (!grant.board.retiring.size) stop(grant, 'stopped');
      } catch {
        // Keep the grant and room quarantined until the next reconciliation.
      }
    })().finally(() => { grant.cleaning = undefined; });
  }

  function cancel(grant: Grant) {
    const board = grant.board;
    board.survivors.delete(grant);
    if (grant.removed?.status === 'stopped') return Promise.resolve();
    if (grant.endpoints.some(endpoint => endpoint.attempted))
      return rotate(board, grant.endpoints.map(endpoint => endpoint.kind), grant.tab.data.user.id);
    stop(grant, 'pending');
    if (board.retiring.size) return board.rotation ?? Promise.resolve();
    board.removals.add(grant);
    return cleanGrant(grant);
  }

  async function leave(tab: RoomSocket, input: Leave) {
    const { roomId, requestId, grantId, mediaEpoch } = input;
    const grant = grants.get(grantId);
    if (!grant || grant.tab !== tab || grant.board.roomId !== roomId || grant.epoch !== mediaEpoch)
      throw new AppError(tab.data.roomId === roomId && tab.data.ready ? 'INVALID_STATE' : 'NOT_IN_ROOM');
    claim(tab, requestId, ['leave', roomId, grantId, mediaEpoch].join(':')).grant = grant;
    if (grant.removed?.status !== 'stopped') await cancel(grant);
    return grant.removed!;
  }

  function deleteLane(lane: Lane) {
    // Start deletion now. A still-running create must settle before absence is final.
    const first = deleteConfirmed(lane.name);
    if (!lane.creating || lane.created) return first;
    return Promise.allSettled([first, lane.creating]).then(() => deleteConfirmed(lane.name));
  }

  async function renew(grant: Grant, nextMediaEpoch: number) {
    try {
      await repo.transaction(async (_, tx) => {
        assertTab(grant.tab, grant.board.roomId, grant.visit);
        const access = await checkAccess(grant.tab, grant.board.roomId, tx);
        assertTab(grant.tab, grant.board.roomId, grant.visit);
        const active = byUser.get(grant.tab.data.user.id);
        if (!sameAdmission(grant.admission, access)) throw unavailable();
        if ((active && active !== grant) || grant.board.closed || grant.board.epoch !== nextMediaEpoch || grant.board.retiring.size ||
            !grant.board.survivors.has(grant)) return;
        grant.tab.emit('media:rejoin', { ...payload(grant), nextMediaEpoch });
      });
    } catch {
      if (byUser.get(grant.tab.data.user.id) === grant) void cancel(grant);
    } finally {
      grant.board.survivors.delete(grant);
    }
  }

  function startDeletions(board: Board) {
    return [...board.retiring].flatMap(kind => {
      const lane = board.lanes.get(kind);
      if (!lane) return [];
      // The next rotation can add a lane while this batch is still in flight.
      lane.deleting ??= deleteLane(lane);
      void lane.deleting.catch(() => {});
      return [{ kind, lane, done: lane.deleting }];
    });
  }

  function unaffected(board: Board, grant: Grant) {
    return grant.endpoints.filter(endpoint => !board.retiring.has(endpoint.kind));
  }

  function abandonedEndpoints(board: Board) {
    return [...board.grants].flatMap(grant => board.survivors.has(grant) ? [] : unaffected(board, grant));
  }

  function cleanBoard(board: Board) {
    const deleting = startDeletions(board);
    return board.rotation ??= (async () => {
      try {
        const abandoned = abandonedEndpoints(board);
        const result = await Promise.allSettled([...deleting.map(item => item.done), ...abandoned.map(removeConfirmed)]);
        for (const { lane } of deleting) lane.deleting = undefined;
        if (result.some(entry => entry.status === 'rejected')) return;
        const next = await repo.transaction(async (store) => {
          await store.forget(deleting.map(({ lane }) => lane.name));
          await store.forgetParticipants(abandoned.map(endpoint => endpoint.identity));
          return board.closed ? board.epoch : store.advance(board.sessionId);
        });
        for (const { kind } of deleting) board.lanes.delete(kind);
        if ([...board.retiring].some(kind => board.lanes.has(kind)) ||
            abandonedEndpoints(board).some(endpoint => !abandoned.includes(endpoint))) return;
        const wasPreviewPending = board.previewPending;
        for (const grant of board.grants) {
          const retained = board.survivors.has(grant) ? unaffected(board, grant) : [];
          if (retained.length) grant.endpoints = retained;
          else stop(grant, 'stopped');
        }
        board.retiring.clear();
        board.previewPending = false;
        board.epoch = next;
        if (board.closed) boards.delete(board.roomId);
        else await Promise.all([...board.survivors].map(grant => renew(grant, next)));
        if (wasPreviewPending) previewConfirmed(board.roomId);
      } catch {
        // Verified deletion is retried if the durable cleanup record cannot be cleared.
      }
    })().finally(() => { board.rotation = undefined; });
  }

  function rotate(board: Board, affected: readonly Kind[], excluded?: string, closing = false) {
    const started = board.retiring.size > 0;
    for (const kind of affected) board.retiring.add(kind);
    board.closed ||= closing;
    for (const grant of board.grants) {
      if (!started && !board.closed && grant.tab.data.user.id !== excluded && grant.expires !== undefined && !grant.removed)
        board.survivors.add(grant);
      if (board.closed || grant.tab.data.user.id === excluded) board.survivors.delete(grant);
      if (!board.survivors.has(grant) || !unaffected(board, grant).length) stop(grant, 'pending');
    }
    return cleanBoard(board);
  }

  async function finishRetirements(board: Board, previewOnly = false, excluded?: string) {
    try {
      const rows = await repo.retiringRooms(board.roomId);
      if (boards.get(board.roomId) !== board) return;
      const lanes = rows.filter(row => board.lanes.get(row.kind)?.name === row.name &&
        (!previewOnly || row.preview_revocation));
      if (!lanes.length) return;
      board.previewPending ||= lanes.some(lane => lane.preview_revocation);
      await rotate(board, lanes.map(lane => lane.kind), excluded);
    } catch {
      // The committed mark remains quarantined for reconciliation.
    }
  }

  function isCurrentInstance(participants: MediaParticipant[], candidate: MediaParticipant) {
    const matches = participants.filter(entry => entry.identity === candidate.identity);
    return matches.length === 1 && matches[0].sid === candidate.sid && !matches[0].tracks.length;
  }

  function admissionDeadline(grant: Grant, endpoint: Endpoint) {
    if (endpoint.attempted && endpoint.renewalGrantId !== grant.id) return;
    const deadline = Math.min(grant.expires ?? 0, endpoint.expires ?? 0);
    if (deadline > now()) return deadline;
  }

  async function onPermissionFailure(grant: Grant, endpoint: Endpoint, error: unknown) {
    if (error instanceof RotationPending) return;
    const owner = continuingGrant(grant, endpoint);
    if (!owner) {
      void removeConfirmed(endpoint).catch(() => {});
    } else if (owner === grant) {
      void cancel(grant);
    } else {
      // The old outcome says nothing about the new grant's connection. Recheck its authority independently.
      try {
        await check(owner, endpoint);
      } catch (failure) {
        if (!(failure instanceof RotationPending) && continuingGrant(owner, endpoint) === owner)
          void cancel(owner);
      }
    }
  }

  async function reconcileParticipant(board: Board, kind: Kind, lane: Lane, participant: MediaParticipant) {
    if (board.retiring.has(kind) || board.closed) return;
    const grant = [...board.grants].find(candidate => !candidate.removed &&
      candidate.endpoints.some(endpoint => endpoint.kind === kind && endpoint.identity === participant.identity));
    const endpoint = grant?.endpoints.find(value => value.kind === kind);
    if (!grant || !endpoint || endpoint.expires === undefined) {
      await removeConfirmed({ room: lane.name, kind, identity: participant.identity, role: 'seated' }).catch(() => {
        void rotate(board, [kind]);
      });
      return;
    }
    if (endpoint.sid === participant.sid && !participant.tracks.length) return;
    if (participant.tracks.length || admissionDeadline(grant, endpoint) === undefined) {
      await cancel(grant);
      return;
    }
    const { room, identity, role } = endpoint;
    try {
      await check(grant, endpoint);
      const participants = await provider!.listParticipants(room);
      await check(grant, endpoint);
      assertAccess(grant, endpoint);
      const deadline = admissionDeadline(grant, endpoint);
      if (!isCurrentInstance(participants, participant) || deadline === undefined) return;

      endpoint.attempted = true;
      // Rechecking the same unfinished instance leaves the replacement admission available.
      if (endpoint.renewalGrantId === grant.id && endpoint.pendingSid !== participant.sid)
        endpoint.renewalGrantId = undefined;
      endpoint.pendingSid = participant.sid;
      await provider!.setPermissions({ room, kind, identity, role }, { canSubscribe: true, sources: [] });
      assertAccess(grant, endpoint);

      const confirmed = await provider!.listParticipants(room);
      await check(grant, endpoint);
      assertAccess(grant, endpoint);
      if (!isCurrentInstance(confirmed, participant) || deadline <= now())
        throw unavailable();
      endpoint.sid = participant.sid;
      endpoint.pendingSid = undefined;
    } catch (error) {
      await onPermissionFailure(grant, endpoint, error);
    }
  }

  async function reconcileBoard(board: Board) {
    if (board.retiring.size) {
      if (!board.rotation) await cleanBoard(board);
      return;
    }
    await finishRetirements(board);
    if (board.retiring.size || boards.get(board.roomId) !== board) return;
    await Promise.all([...board.removals].map(cleanGrant));
    await Promise.all([...board.grants].filter(grant => !grant.removed && grant.expires !== undefined)
      .map(async grant => {
        if (grant.expires! <= now()) {
          grant.data = undefined;
          if (!grant.endpoints.some(endpoint => endpoint.sid)) {
            void cancel(grant);
            return;
          }
        }
        const epoch = board.epoch;
        try {
          if (current(grant)) await check(grant);
          else await Promise.all(grant.endpoints.map(endpoint => check(grant, endpoint)));
        } catch (error) {
          if (!(error instanceof RotationPending) && epoch === board.epoch && !board.survivors.has(grant))
            void cancel(grant);
        }
      }));
    if (board.retiring.size) return;
    await Promise.all([...board.lanes].map(async ([kind, lane]) => {
      if (!lane.created) return;
      try {
        const participants = await provider!.listParticipants(lane.name);
        await Promise.all(participants.map(participant => reconcileParticipant(board, kind, lane, participant)));
      } catch {
        void rotate(board, [kind]);
      }
    }));
  }

  function onTabLeft(tab: RoomSocket) {
    const grant = byUser.get(tab.data.user.id);
    if (grant?.tab === tab) void cancel(grant);
  }

  function needsWatchRotation(board: Board) {
    return [...board.grants].some(grant => grant.admission.role === 'watch' && !grant.removed);
  }

  return {
    join, leave, onTabLeft,
    userLeft(roomId: string, userId: string) {
      const grant = byUser.get(userId);
      if (grant?.board.roomId === roomId) void cancel(grant);
    },
    moderation(roomId: string, userId: string) {
      const grant = byUser.get(userId);
      const board = boards.get(roomId);
      if (board && grant?.board === board) return rotate(board, grant.endpoints.map(endpoint => endpoint.kind), userId);
      return board ? finishRetirements(board, false, userId) : Promise.resolve();
    },
    markModeration(tx: Database, roomId: string, userId: string) {
      const grant = byUser.get(userId);
      if (grant?.board.roomId === roomId) return repo.within(tx).mark(roomId, grant.endpoints.map(endpoint => endpoint.kind));
    },
    preview(roomId: string) {
      const board = boards.get(roomId);
      if (board && needsWatchRotation(board)) {
        board.previewPending = true;
        return rotate(board, ['main']);
      }
      return board ? finishRetirements(board, true) : Promise.resolve();
    },
    markPreview(tx: Database, roomId: string) {
      const board = boards.get(roomId);
      if (board && needsWatchRotation(board)) return repo.within(tx).mark(roomId, ['main'], true);
    },
    previewPending(roomId: string, tx?: Database) {
      if (boards.get(roomId)?.previewPending) return Promise.resolve(true);
      return provider ? (tx ? repo.within(tx) : repo).pendingPreview(roomId) : Promise.resolve(false);
    },
    markUser(tx: Database, roomId: string, userId: string) {
      const grant = byUser.get(userId);
      if (grant?.board.roomId === roomId) return repo.within(tx).markParticipants(grant.endpoints.map(endpoint => endpoint.identity));
    },
    close(roomId: string, sessionId?: string) {
      const board = boards.get(roomId);
      if (board && (!sessionId || board.sessionId === sessionId)) void rotate(board, kinds, undefined, true);
    },
    markClosed(tx: Database, roomId: string) {
      if (provider) return repo.within(tx).mark(roomId, kinds);
    },
    async drain() {
      await Promise.all([...boards.values()].flatMap(board => [
        board.rotation, ...[...board.grants].map(grant => grant.cleaning),
      ]));
    },
    async reconcile() {
      if (!provider) return;
      await recover().catch(() => {});
      await Promise.all([...boards.values()].map(reconcileBoard));
      const retained = new Set([...requests.values()].filter(request => request.expires > now()).map(request => request.grant));
      for (const [id, grant] of grants)
        if (grant.removed?.status === 'stopped' && !retained.has(grant)) grants.delete(id);
    },
  };
}

export type MediaAccess = ReturnType<typeof createMediaAccess>;
