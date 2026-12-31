import type { ClientToServerEvents, MediaCallCount, MediaJoin, MediaLeave, MediaSource, MediaSourceResult, MediaState, Participant } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
import { AppError } from '../../../platform/appError.ts';
import type { RoomSocket } from '../../../platform/socket.ts';
import { sameAdmission, type Admission } from '../policies/access.ts';
import { applySourceCommand, expireSourceSlots, type SourceCommand, type SourceReservation, type SourceSlots } from '../policies/source-slots.ts';
import { sourceKind, sourcesMatch, verifiedTracks } from '../policies/publication.ts';
import type { createMediaRepository } from '../repositories/rooms.ts';
import type { MediaParticipant, MediaProvider, MediaTarget } from './provider.ts';

type Kind = MediaTarget['kind'];
const kinds = ['main', 'screen'] as const;
const rejoinWindowMs = 60_000;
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
  pass?: Promise<void>;
  nextPass?: Promise<void>;
  closed: boolean;
  previewPending: boolean;
  slots: SourceSlots;
  callCount?: MediaCallCount;
};
type Endpoint = MediaTarget & {
  sid?: string;
  pendingSid?: string;
  expires?: number;
  attempted: boolean;
  renewalGrantId?: string;
  publication?: Promise<unknown>;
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
  state?: MediaState;
  confirmedMain?: boolean;
  rejoinUntil?: number;
  sourceCycles?: Map<MediaSource, { cycle: number; result?: MediaSourceResult }>;
};
type Join = Parameters<ClientToServerEvents['media:join']>[0];
type Leave = Parameters<ClientToServerEvents['media:leave']>[0];
type SourceInput = Parameters<ClientToServerEvents['media:source']>[0];
type Request = {
  tab: RoomSocket; fingerprint: string; expires: number; grant?: Grant;
  sourceResult?: MediaSourceResult; sourceCycle?: number;
};

export function createMediaAccess({ repo, provider, checkAccess, previewConfirmed, recipients, now, newId }: {
  repo: ReturnType<typeof createMediaRepository>;
  provider?: MediaProvider;
  checkAccess: CheckMediaAccess;
  previewConfirmed: (roomId: string) => void;
  recipients: (roomId: string) => Iterable<RoomSocket>;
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
  let callCountRevision = 0;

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

  function check<T = void>(grant: Grant, endpoint?: Endpoint, checked?: () => T) {
    return repo.transaction(async (store, tx) => {
      assertAccess(grant, endpoint);
      const access = await checkAccess(grant.tab, grant.board.roomId, tx);
      const ids = (endpoint ? [endpoint] : grant.endpoints).map(value => value.identity);
      if (await store.pending(grant.board.roomId, endpoint?.kind)) throw new RotationPending();
      if (!sameAdmission(grant.admission, access) || await store.pendingParticipants(ids)) throw unavailable();
      assertAccess(grant, endpoint);
      return checked?.();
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
        const { sessionId } = admission;
        const epoch = await store.advance(sessionId);
        board = { roomId, sessionId, epoch, slots: { sessionId, epoch, revision: 0, reservations: [] },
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
      const grant: Grant = { board, tab, visit, admission, id: newId(), epoch: board.epoch, endpoints,
        rejoinUntil: active?.rejoinUntil };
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
      publishCallCount(grant.board);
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
    replay(tab);
    return data;
  }

  function payload(grant: Grant) {
    return { roomId: grant.board.roomId, grantId: grant.id, mediaEpoch: grant.epoch };
  }

  function receives(tab: RoomSocket, state: Pick<MediaState, 'roomId' | 'sessionId'>) {
    return tab.connected && tab.data.ready && !tab.data.revoked && !tab.data.passViewer &&
      tab.data.roomId === state.roomId && tab.data.sessionId === state.sessionId &&
      (!tab.data.isLurker || !boards.get(state.roomId)?.previewPending);
  }

  function sendState(tab: RoomSocket, state: MediaState) {
    if (!receives(tab, state)) return;
    if (tab.data.isLurker) {
      const visible = { ...state, sources: state.sources.filter(source => source !== 'screen_share') };
      delete visible.screenIdentity;
      tab.emit('media:state', visible);
    } else tab.emit('media:state', state);
  }

  function replay(tab: RoomSocket) {
    const { roomId, sessionId } = tab.data;
    const board = boards.get(roomId ?? '');
    if (roomId && sessionId && receives(tab, { roomId, sessionId })) {
      const count = board?.sessionId === sessionId ? board.callCount : undefined;
      tab.emit('media:call-count', count ?? { roomId, sessionId, mediaEpoch: null, revision: 0, count: 0 });
    }
    for (const grant of board?.grants ?? []) {
      const state = grant.state;
      if (state?.sources.some(source => !tab.data.isLurker || source !== 'screen_share')) sendState(tab, state);
    }
  }

  function canCount(grant: Grant) {
    const { board, tab, visit, admission } = grant;
    return grant.expires !== undefined && admission.role !== 'watch' && current(grant) &&
      !tab.data.isLurker && tab.data.roomVisit === visit && receives(tab, board);
  }

  function publishCallCount(board: Board, removedMember?: string) {
    if (boards.get(board.roomId) !== board) return;
    const { roomId, sessionId, epoch: mediaEpoch } = board;
    const callers = new Set<string>();
    for (const grant of board.grants)
      if (grant.confirmedMain && canCount(grant)) callers.add(grant.tab.data.user.id);
    const count = callers.size;
    if (board.callCount?.count === count && board.callCount.mediaEpoch === mediaEpoch) return;
    const update = board.callCount = { roomId, sessionId, mediaEpoch, revision: ++callCountRevision, count };
    for (const tab of recipients(roomId))
      if (tab.data.user.id !== removedMember && receives(tab, update)) tab.emit('media:call-count', update);
  }

  function confirmMain(grant: Grant, endpoint: Endpoint) {
    if (endpoint.kind !== 'main' || grant.confirmedMain || !canCount(grant)) return;
    grant.confirmedMain = true;
    publishCallCount(grant.board);
  }

  function flags(tab: RoomSocket, participant: Pick<Participant, 'userId'>, includeScreen = true) {
    const state = byUser.get(participant.userId)?.state;
    const sources = state && receives(tab, state) ? state.sources : [];
    return {
      isMicOn: sources.includes('microphone'),
      isCameraOn: sources.includes('camera'),
      isScreenSharing: includeScreen && !tab.data.isLurker && sources.includes('screen_share'),
    };
  }

  function slots(grant: Grant, endpoint?: Endpoint) {
    return grant.board.slots.reservations.filter(slot =>
      slot.grantId === grant.id && (!endpoint || sourceKind(slot.source) === endpoint.kind));
  }

  function publishState(grant: Grant, clear = false) {
    if (!clear) assertGrant(grant);
    const old = grant.state?.sources ?? [];
    const sources = clear ? [] : slots(grant).filter(slot => slot.status === 'active').map(slot => slot.source).sort();
    if (sources.length === old.length && sources.every((source, i) => source === old[i])) return;
    const identity = grant.endpoints.find(endpoint => endpoint.kind === 'main')?.identity ?? grant.state?.identity;
    const screenIdentity = grant.endpoints.find(endpoint => endpoint.kind === 'screen')?.identity;
    if (!identity) return;
    const { roomId, sessionId } = grant.board;
    grant.state = {
      roomId, sessionId, mediaEpoch: grant.epoch, revision: ++revision, userId: grant.tab.data.user.id,
      identity, sources, ...(sources.includes('screen_share') && { screenIdentity }),
    };
    const oldAV = old.filter(source => source !== 'screen_share');
    const nextAV = sources.filter(source => source !== 'screen_share');
    for (const tab of recipients(roomId)) {
      if (tab.data.isLurker && oldAV.length === nextAV.length && oldAV.every((source, i) => source === nextAV[i])) continue;
      sendState(tab, grant.state);
    }
  }

  function apply(grant: Grant, step: { source: MediaSource } & (
    { action: 'reserve' } | { action: 'stop' | 'confirmStarted' | 'confirmRemoved'; revision: number }
  )) {
    const { board, id: grantId, epoch, tab } = grant;
    const command: SourceCommand = {
      ...step, sessionId: board.sessionId, epoch, grantId, holderId: tab.data.user.id,
      nowMs: now(), role: 'seated',
    };
    const result = applySourceCommand(board.slots, command);
    board.slots = result.state;
    return result.decision;
  }

  function sourceStatus(grant: Grant, source: MediaSource, status: 'active' | 'stopped') {
    const result = { status, revision: ++revision };
    const entry = grant.sourceCycles?.get(source);
    if (entry) entry.result = result;
    grant.tab.emit('media:source-status', { ...payload(grant), source, ...result });
  }

  function transition(grant: Grant, slot: SourceReservation, action: 'confirmStarted' | 'confirmRemoved' | 'stop') {
    const decision = apply(grant, { action, source: slot.source, revision: slot.revision });
    if (decision.status === 'active' || decision.status === 'stopped') sourceStatus(grant, slot.source, decision.status);
  }

  function inEndpoint<T>(endpoint: Endpoint, work: () => Promise<T>) {
    const operation = Promise.resolve(endpoint.publication).catch(() => {}).then(work);
    const settled = operation.finally(() => {
      if (endpoint.publication === settled) endpoint.publication = undefined;
    });
    endpoint.publication = settled;
    return settled;
  }

  async function observed(endpoint: Endpoint) {
    const participants = (await provider!.listParticipants(endpoint.room))
      .filter(participant => participant.identity === endpoint.identity);
    if (participants.length !== 1 || participants[0].sid !== endpoint.sid) throw unavailable();
    return participants[0];
  }

  function allowedSources(held: readonly SourceReservation[]) {
    return held.filter(slot => slot.status !== 'revoking').map(slot => slot.source);
  }

  async function permissions(grant: Grant, endpoint: Endpoint) {
    assertGrant(grant);
    const held = slots(grant, endpoint);
    const allowed = allowedSources(held);
    const { room, kind, identity, role, sid } = endpoint;
    await provider!.setPermissions({ room, kind, identity, role }, { canSubscribe: true, sources: allowed });
    const participant = await observed(endpoint);
    await check(grant, endpoint);
    assertGrant(grant);
    grant.board.slots = expireSourceSlots(grant.board.slots, now());
    const latest = slots(grant, endpoint);
    const tracks = verifiedTracks(participant, allowed);
    if (endpoint.sid !== sid || latest.length !== held.length ||
        latest.some((slot, index) => held[index] !== slot) ||
        !sourcesMatch(participant, allowed) || !tracks) throw unavailable();
    for (const slot of held) {
      if (slot.status === 'revoking') transition(grant, slot, 'confirmRemoved');
      if (slot.status === 'active' && !tracks.has(slot.source)) transition(grant, slot, 'stop');
    }
    publishState(grant);
  }

  async function changeSource(grant: Grant, endpoint: Endpoint, input: SourceInput, request: Request) {
    const { source, enabled } = input;
    let tentative = false;
    const decision = await check(grant, endpoint, () => {
      assertGrant(grant);
      if (!endpoint.sid) throw unavailable();
      grant.board.slots = expireSourceSlots(grant.board.slots, now());
      const slot = slots(grant, endpoint).find(held => held.source === source);
      if (request.sourceResult) {
        if (enabled && slot?.status === 'revoking') throw new AppError('INVALID_STATE');
        return false;
      }
      if (enabled) {
        const reserved = apply(grant, { action: 'reserve', source });
        if (reserved.status === 'rejected') throw reserved.code === 'SOURCE_FULL'
          ? new AppError('SOURCE_FULL', 'This source is full. You can stay in the call.', 409)
          : new AppError(reserved.code);
        if (reserved.status === 'ignored' || reserved.status === 'revoking') throw unavailable();
        if (!slot) {
          tentative = true;
          (grant.sourceCycles ??= new Map()).set(source, { cycle: reserved.revision });
        }
        request.sourceCycle = grant.sourceCycles?.get(source)?.cycle;
      } else if (slot) {
        tentative = slot.status !== 'revoking';
        transition(grant, slot, 'stop');
      }
      return enabled ? !slot : !!slot;
    }).catch(error => {
      if (!tentative) throw error;
      // The slot changed under the session lock, but its transaction did not commit.
      void cancel(grant);
      throw unavailable();
    });
    assertGrant(grant);
    if (request.sourceResult) {
      const entry = grant.sourceCycles?.get(source);
      if (entry?.cycle === request.sourceCycle) return entry?.result ?? request.sourceResult;
      throw new AppError('INVALID_STATE');
    }
    if (!enabled) request.sourceCycle = grant.sourceCycles?.get(source)?.cycle;
    if (decision) {
      try {
        await permissions(grant, endpoint);
      } catch (error) {
        void onPermissionFailure(grant, endpoint, error);
        if (enabled) throw unavailable();
        const entry = grant.sourceCycles?.get(source);
        return request.sourceResult = entry?.cycle === request.sourceCycle && entry?.result?.status === 'stopped'
          ? entry.result : { status: 'pending', revision: ++revision };
      }
    }
    assertGrant(grant);
    const slot = slots(grant, endpoint).find(held => held.source === source);
    if (enabled && (!slot || slot.status === 'revoking')) throw unavailable();
    const known = grant.sourceCycles?.get(source)?.result;
    const status = slot?.status === 'revoking' ? 'pending' : slot?.status ?? 'stopped';
    return request.sourceResult = known ?? { status, revision: ++revision };
  }

  async function source(tab: RoomSocket, input: SourceInput) {
    const { roomId, grantId, mediaEpoch, requestId, source, enabled } = input;
    assertTab(tab, roomId);
    if (tab.data.isLurker) throw new AppError('READ_ONLY');
    const grant = grants.get(grantId);
    if (!grant || grant.tab !== tab || grant.visit !== tab.data.roomVisit || grant.epoch !== mediaEpoch ||
        grant.board.roomId !== roomId) throw new AppError('INVALID_STATE');
    assertGrant(grant);
    const request = claim(tab, requestId, ['source', roomId, grantId, mediaEpoch, source, enabled].join(':'));
    const endpoint = grant.endpoints.find(value => value.kind === sourceKind(source));
    if (!endpoint) throw unavailable();
    return inEndpoint(endpoint, () => changeSource(grant, endpoint, input, request));
  }

  async function reconcileTracks(grant: Grant, endpoint: Endpoint) {
    if (endpoint.publication || !current(grant)) return;
    await inEndpoint(endpoint, async () => {
      if (!current(grant)) return;
      const participant = await observed(endpoint);
      await check(grant, endpoint);
      assertGrant(grant);
      grant.board.slots = expireSourceSlots(grant.board.slots, now());
      const held = slots(grant, endpoint);
      // A revoking source can still appear before the SFU applies its reduced permissions.
      const permitted = held.map(slot => slot.source);
      const tracks = verifiedTracks(participant, permitted);
      if (!tracks || (!held.some(slot => slot.status === 'revoking') && !sourcesMatch(participant, permitted)))
        throw unavailable();
      for (const slot of held) {
        if (slot.status === 'pending' && tracks.has(slot.source)) transition(grant, slot, 'confirmStarted');
        if (slot.status === 'active' && !tracks.has(slot.source)) transition(grant, slot, 'stop');
      }
      if (slots(grant, endpoint).some(slot => slot.status === 'revoking')) await permissions(grant, endpoint);
      else publishState(grant);
      confirmMain(grant, endpoint);
    }).catch(error => onPermissionFailure(grant, endpoint, error));
  }

  function stop(grant: Grant, status: MediaLeave['status'], notify = true) {
    if (grant.removed?.status === status) return;
    publishState(grant, true);
    grant.removed = { status, revision: ++revision };
    if (grant.confirmedMain) publishCallCount(grant.board);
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
        const retained = [...board.survivors].flatMap(grant => unaffected(board, grant)
          .filter(endpoint => slots(grant, endpoint).length));
        const result = await Promise.allSettled([...deleting.map(item => item.done), ...abandoned.map(removeConfirmed),
          ...retained.map(async endpoint => {
            try {
              const { room, kind, identity, role } = endpoint;
              await provider!.setPermissions({ room, kind, identity, role }, { canSubscribe: true, sources: [] });
              const participant = await observed(endpoint);
              if (participant.tracks.length || !sourcesMatch(participant, [])) throw unavailable();
            } catch {
              board.retiring.add(endpoint.kind);
              throw unavailable();
            }
          })]);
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
          for (const slot of slots(grant)) sourceStatus(grant, slot.source, 'stopped');
          const retained = board.survivors.has(grant) ? unaffected(board, grant) : [];
          if (retained.length) {
            grant.endpoints = retained;
            grant.rejoinUntil = now() + rejoinWindowMs;
          } else stop(grant, 'stopped');
        }
        board.retiring.clear();
        board.previewPending = false;
        board.epoch = next;
        board.slots = { sessionId: board.sessionId, epoch: next, revision: 0, reservations: [] };
        if (board.closed) boards.delete(board.roomId);
        else {
          publishCallCount(board);
          await Promise.all([...board.survivors].map(grant => renew(grant, next)));
        }
        if (wasPreviewPending) previewConfirmed(board.roomId);
      } catch {
        // Verified deletion is retried if the durable cleanup record cannot be cleared.
      }
    })().finally(() => { board.rotation = undefined; });
  }

  function rotate(board: Board, affected: readonly Kind[], excluded?: string,
    { closing = false, removedMember = false } = {}) {
    const started = board.retiring.size > 0;
    for (const kind of affected) board.retiring.add(kind);
    board.closed ||= closing;
    for (const grant of board.grants)
      for (const endpoint of grant.endpoints) if (endpoint.publication) board.retiring.add(endpoint.kind);
    publishCallCount(board, removedMember ? excluded : undefined);
    for (const grant of board.grants) {
      if (!started && !board.closed && grant.tab.data.user.id !== excluded && grant.expires !== undefined && !grant.removed)
        board.survivors.add(grant);
      if (board.closed || grant.tab.data.user.id === excluded) board.survivors.delete(grant);
      publishState(grant, true);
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
      await rotate(board, lanes.map(lane => lane.kind), excluded, { removedMember: excluded !== undefined });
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

  function observesLane(board: Board, kind: Kind, lane: Lane, epoch: number) {
    return !board.closed && !board.retiring.size && board.epoch === epoch && board.lanes.get(kind) === lane;
  }

  function awaitingRejoin(grant: Grant, endpoint: Endpoint) {
    // The client disconnects its carried endpoints before attaching with the replacement grant.
    if (grant.epoch !== grant.board.epoch) return (grant.rejoinUntil ?? 0) > now();
    return endpoint.renewalGrantId === grant.id && (grant.expires ?? grant.rejoinUntil ?? 0) > now();
  }

  async function reconcileParticipant(board: Board, kind: Kind, lane: Lane, epoch: number, participant: MediaParticipant) {
    if (!observesLane(board, kind, lane, epoch)) return;
    const grant = [...board.grants].find(candidate => !candidate.removed &&
      candidate.endpoints.some(endpoint => endpoint.kind === kind && endpoint.identity === participant.identity));
    const endpoint = grant?.endpoints.find(value => value.kind === kind);
    if (!grant || !endpoint || endpoint.expires === undefined) {
      await removeConfirmed({ room: lane.name, kind, identity: participant.identity, role: 'seated' }).catch(() => {
        if (observesLane(board, kind, lane, epoch)) void rotate(board, [kind]);
      });
      return;
    }
    if (endpoint.sid === participant.sid) {
      if (participant.tracks.length || slots(grant, endpoint).length ||
          (kind === 'main' && !grant.confirmedMain && canCount(grant)) ||
          (!endpoint.publication && !sourcesMatch(participant, []))) await reconcileTracks(grant, endpoint);
      return;
    }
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
      if (!isCurrentInstance(confirmed, participant) || deadline <= now() ||
          !sourcesMatch(confirmed.find(entry => entry.sid === participant.sid)!, []))
        throw unavailable();
      endpoint.sid = participant.sid;
      endpoint.pendingSid = undefined;
      confirmMain(grant, endpoint);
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
      const epoch = board.epoch;
      try {
        const attached = [...board.grants].flatMap(grant => {
          const endpoint = grant.endpoints.find(value => value.kind === kind);
          return endpoint?.sid ? [{ grant, endpoint, sid: endpoint.sid }] : [];
        });
        const participants = await provider!.listParticipants(lane.name);
        await Promise.all(participants.map(participant => reconcileParticipant(board, kind, lane, epoch, participant)));
        if (!observesLane(board, kind, lane, epoch)) return;
        for (const { grant, endpoint, sid } of attached) {
          if (grant.removed || endpoint.sid !== sid ||
              participants.some(participant => participant.identity === endpoint.identity && participant.sid === sid)) continue;
          if (kind === 'main' && grant.confirmedMain) {
            grant.confirmedMain = false;
            publishCallCount(board);
          }
          if (!endpoint.publication && !awaitingRejoin(grant, endpoint)) void cancel(grant);
        }
      } catch {
        if (observesLane(board, kind, lane, epoch)) void rotate(board, [kind]);
      }
    }));
  }

  function startPass(board: Board) {
    return board.pass = reconcileBoard(board).finally(() => { board.pass = undefined; });
  }

  // One pass at a time: overlapping ones would repeat every check and could read a half-finished admission.
  // Everyone who asks meanwhile shares the single pass that follows.
  function checkBoard(board: Board) {
    if (!board.pass) return board.nextPass ?? startPass(board);
    return board.nextPass ??= board.pass.catch(() => {}).then(() => {
      board.nextPass = undefined;
      if (boards.get(board.roomId) === board) return startPass(board);
    });
  }

  function onTabLeft(tab: RoomSocket) {
    const grant = byUser.get(tab.data.user.id);
    if (grant?.tab === tab) void cancel(grant);
  }

  function needsWatchRotation(board: Board) {
    return [...board.grants].some(grant => grant.admission.role === 'watch' && !grant.removed);
  }

  return {
    join, leave, source, replay, flags, onTabLeft,
    checkRoom(name: string) {
      for (const board of boards.values())
        if ([...board.lanes.values()].some(lane => lane.name === name)) void checkBoard(board).catch(() => { /* The next job retries. */ });
    },
    userLeft(roomId: string, userId: string) {
      const grant = byUser.get(userId);
      if (grant?.board.roomId === roomId) void cancel(grant);
    },
    moderation(roomId: string, userId: string) {
      const grant = byUser.get(userId);
      const board = boards.get(roomId);
      if (board && grant?.board === board)
        return rotate(board, grant.endpoints.map(endpoint => endpoint.kind), userId, { removedMember: true });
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
      if (board && (!sessionId || board.sessionId === sessionId)) void rotate(board, kinds, undefined, { closing: true });
    },
    markClosed(tx: Database, roomId: string) {
      if (provider) return repo.within(tx).mark(roomId, kinds);
    },
    async drain() {
      for (;;) {
        const pending = [
          ...[...boards.values()].flatMap(board => [board.nextPass ?? board.pass, board.rotation]),
          ...[...grants.values()].map(grant => grant.cleaning),
        ].filter(work => work !== undefined);
        if (!pending.length) return;
        // A room check can start a rotation or grant cleanup before it settles.
        await Promise.allSettled(pending);
      }
    },
    async reconcile() {
      if (!provider) return;
      await recover().catch(() => {});
      await Promise.all([...boards.values()].map(checkBoard));
      const retained = new Set([...requests.values()].filter(request => request.expires > now()).map(request => request.grant));
      for (const [id, grant] of grants)
        if (grant.removed?.status === 'stopped' && !retained.has(grant)) grants.delete(id);
    },
  };
}

export type MediaAccess = ReturnType<typeof createMediaAccess>;
