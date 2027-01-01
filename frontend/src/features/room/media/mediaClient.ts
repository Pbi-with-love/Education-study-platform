import type {
  AckResult,
  MediaJoin,
  MediaSource,
  MediaSourceResult,
  MediaState,
} from '@nexus/contracts';
import {
  createLiveKitRoomAdapter,
  type LiveKitConnectionKind,
  type MediaRemoteTrackPublication,
  type MediaRoomConnection,
} from './livekitAdapter';
import {
  createLocalDeviceController,
  type LocalMediaStreamLike,
  type LocalMediaTrackLike,
  type MediaDevicesLike,
} from './localDevices';
import {
  createVideoVisibilityPolicy,
  type RemotePublicationSource,
  type VisibilitySourceLike,
  type VisibilityTimersLike,
} from './videoVisibility';

const RETRY_TIMEOUT_MS = 30_000;

export interface DisplayMediaDevicesLike {
  getDisplayMedia(constraints: { video: boolean; audio: boolean }): Promise<LocalMediaStreamLike>;
}

export interface MediaSocketLike {
  readonly connected: boolean;
  emit(
    event: string,
    payload: Record<string, unknown>,
    ack: (result: AckResult<unknown>) => void,
  ): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
  off(event: string, listener: (...args: unknown[]) => void): void;
}

export type RoomMediaClientStatus =
  | 'idle'
  | 'joining'
  | 'connected'
  | 'reconnecting'
  | 'timed_out'
  | 'revoked'
  | 'failed';

export interface RoomMediaSourceState {
  readonly status: 'off' | 'requesting' | 'previewing' | 'pending' | 'active';
  readonly errorCode: string | null;
}

export interface RoomMediaClientState {
  readonly status: RoomMediaClientStatus;
  readonly grantId: string | null;
  readonly mediaEpoch: number | null;
  readonly seatIntact: boolean;
  readonly errorCode: string | null;
  readonly revocationPending: boolean;
  readonly canSubscribeAv: boolean;
  readonly canSubscribeScreen: boolean;
  readonly audioPlaybackBlocked: boolean;
  readonly sources: {
    readonly microphone: RoomMediaSourceState;
    readonly camera: RoomMediaSourceState;
    readonly screen_share: RoomMediaSourceState;
  };
}

export interface RoomMediaActionResult {
  readonly ok: boolean;
  readonly errorCode?: string;
}

export interface CreateRoomMediaClientOptions {
  readonly roomId: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly role: 'seated' | 'watch';
  readonly socket: MediaSocketLike;
  readonly createConnection?: (
    kind: LiveKitConnectionKind,
    opts: { maxRetryDurationMs: number; shouldRetry: () => boolean },
  ) => MediaRoomConnection;
  readonly mediaDevices?: MediaDevicesLike | null;
  readonly displayMedia?: DisplayMediaDevicesLike | null;
  readonly visibilitySource?: VisibilitySourceLike;
  readonly now?: () => number;
  readonly timers?: VisibilityTimersLike;
  readonly createRequestId?: () => string;
  readonly rememberedSettings?: { micOn?: boolean; cameraOn?: boolean };
}

interface PeerMediaMapping {
  identity: string;
  screenIdentity?: string;
  sources: Set<MediaSource>;
  lastRevision: number;
}

interface TrackedPublicationRecord {
  readonly policyId: string;
  readonly connKind: LiveKitConnectionKind;
  readonly publication: MediaRemoteTrackPublication;
}

const DEFAULT_TIMERS: VisibilityTimersLike = {
  setTimeout: (cb, delayMs) => globalThis.setTimeout(cb, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createRoomMediaClient(options: CreateRoomMediaClientOptions) {
  const {
    roomId,
    sessionId,
    userId,
    role,
    socket,
    displayMedia = null,
    visibilitySource,
    now,
    timers = DEFAULT_TIMERS,
  } = options;

  const createConnection = options.createConnection ?? createLiveKitRoomAdapter;
  const createRequestId =
    options.createRequestId ?? (() => globalThis.crypto.randomUUID().toLowerCase());

  const localDevices = createLocalDeviceController({
    mediaDevices: options.mediaDevices,
  });

  let disposed = false;
  let status: RoomMediaClientStatus = 'idle';
  let grantId: string | null = null;
  let mediaEpoch: number | null = null;
  let seatIntact = true;
  let errorCode: string | null = null;
  let revocationPending = false;
  let canSubscribeAv = false;
  let canSubscribeScreen = false;
  let audioPlaybackBlocked = false;

  const sources: Record<MediaSource, RoomMediaSourceState> = {
    microphone: { status: 'off', errorCode: null },
    camera: { status: 'off', errorCode: null },
    screen_share: { status: 'off', errorCode: null },
  };

  let callGeneration = 0;
  let retriesStopped = false;
  let retryTimerHandle: unknown = null;
  let pendingJoinAck = false;
  let initialConnectsDone = false;
  let hadTransportOutage = false;
  let pendingDisconnectPromise: Promise<unknown> = Promise.resolve();
  const heldAbandonedGrants = new Map<string, number>();
  const pendingLeaveGrants = new Map<string, number>();

  let avConnection: MediaRoomConnection | null = null;
  let screenConnection: MediaRoomConnection | null = null;
  const staleConnections = new Set<MediaRoomConnection>();
  let avUnsubs: Array<() => void> = [];
  let screenUnsubs: Array<() => void> = [];

  let screenTrack: LocalMediaTrackLike | null = null;
  let screenTrackEndedListener: (() => void) | null = null;

  const pendingSourceTokens: Record<MediaSource, number> = {
    microphone: 0,
    camera: 0,
    screen_share: 0,
  };
  const lastSourceRevision: Record<MediaSource, number> = {
    microphone: 0,
    camera: 0,
    screen_share: 0,
  };

  const peersByUserId = new Map<string, PeerMediaMapping>();
  const bufferedStatesByEpoch = new Map<number, Map<string, MediaState>>();
  const publicationsByPolicyId = new Map<string, TrackedPublicationRecord>();
  const subscribedTracks = new Map<string, MediaRemoteTrackPublication>();
  const reconnectingKinds = new Set<LiveKitConnectionKind>();
  let visibleRemoteUserIds = new Set<string>();
  const listeners = new Set<() => void>();

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  const visibilityPolicy = createVideoVisibilityPolicy({
    now,
    timers,
    visibilitySource,
    onSubscriptionChange: (policyId, subscribed) => {
      const record = publicationsByPolicyId.get(policyId);
      if (!record) return;
      const conn = record.connKind === 'av' ? avConnection : screenConnection;
      conn?.setSubscribed(record.publication.participantIdentity, record.publication.trackSid, subscribed);
    },
  });

  function clearRetryTimer(): void {
    if (retryTimerHandle !== null) {
      timers.clearTimeout(retryTimerHandle);
      retryTimerHandle = null;
    }
  }

  function emitSocket<T>(
    event: string,
    payload: Record<string, unknown>,
  ): Promise<AckResult<T>> {
    return new Promise((resolve) => {
      socket.emit(event, payload, (result) => {
        resolve(result as AckResult<T>);
      });
    });
  }

  function detachScreenTrack(stopTrack = true): void {
    if (screenTrack && screenTrackEndedListener) {
      screenTrack.removeEventListener('ended', screenTrackEndedListener);
    }
    if (stopTrack && screenTrack) {
      screenTrack.stop();
    }
    screenTrack = null;
    screenTrackEndedListener = null;
  }

  function stopSourceCapture(source: MediaSource): void {
    pendingSourceTokens[source] += 1;
    if (source === 'microphone') {
      localDevices.stopSource('mic');
    } else if (source === 'camera') {
      localDevices.stopSource('camera');
    } else {
      detachScreenTrack(true);
    }
    sources[source] = { status: 'off', errorCode: null };
  }

  function stopAllCaptures(): void {
    stopSourceCapture('microphone');
    stopSourceCapture('camera');
    stopSourceCapture('screen_share');
  }

  function clearRemoteTracking(): void {
    for (const policyId of publicationsByPolicyId.keys()) {
      visibilityPolicy.removePublication(policyId);
    }
    publicationsByPolicyId.clear();
    subscribedTracks.clear();
    peersByUserId.clear();
  }

  function releaseGrant(targetGrantId: string, targetEpoch: number): void {
    if (!socket.connected) return;
    void emitSocket('media:leave', {
      roomId,
      grantId: targetGrantId,
      mediaEpoch: targetEpoch,
      requestId: createRequestId(),
    });
  }

  function flushHeldAbandonedGrants(keepGrantId: string | null = null): void {
    for (const [heldGrantId, heldEpoch] of heldAbandonedGrants.entries()) {
      heldAbandonedGrants.delete(heldGrantId);
      if (heldGrantId !== keepGrantId) {
        releaseGrant(heldGrantId, heldEpoch);
      }
    }
  }

  function cleanupLocalConnections(
    conns: ReadonlyArray<MediaRoomConnection | null>,
    unsubs: ReadonlyArray<() => void>,
  ): void {
    for (const unsub of unsubs) unsub();
    for (const conn of conns) {
      if (!conn) continue;
      conn.stopRetries();
      if (disposed) {
        conn.dispose();
      } else if (!staleConnections.has(conn)) {
        staleConnections.add(conn);
        void conn.disconnect();
      }
    }
  }

  function teardownConnections(disposeConnections: boolean): void {
    for (const unsub of avUnsubs) unsub();
    avUnsubs = [];
    for (const unsub of screenUnsubs) unsub();
    screenUnsubs = [];

    const oldAv = avConnection;
    const oldScreen = screenConnection;
    avConnection = null;
    screenConnection = null;
    const disconnectPromises: Promise<unknown>[] = [];

    if (oldAv) {
      oldAv.stopRetries();
      if (disposeConnections) {
        oldAv.dispose();
      } else {
        staleConnections.add(oldAv);
        disconnectPromises.push(oldAv.disconnect());
      }
    }
    if (oldScreen) {
      oldScreen.stopRetries();
      if (disposeConnections) {
        oldScreen.dispose();
      } else {
        staleConnections.add(oldScreen);
        disconnectPromises.push(oldScreen.disconnect());
      }
    }
    if (disconnectPromises.length > 0) {
      pendingDisconnectPromise = pendingDisconnectPromise.then(() =>
        Promise.allSettled(disconnectPromises),
      );
    }
    if (disposeConnections) {
      for (const conn of staleConnections) {
        conn.dispose();
      }
      staleConnections.clear();
    }

    canSubscribeAv = false;
    canSubscribeScreen = false;
    audioPlaybackBlocked = false;
  }

  function findPeerForPublication(
    connKind: LiveKitConnectionKind,
    participantIdentity: string,
  ): { userId: string; mapping: PeerMediaMapping } | null {
    for (const [peerUserId, mapping] of peersByUserId.entries()) {
      if (connKind === 'av' && mapping.identity === participantIdentity) {
        return { userId: peerUserId, mapping };
      }
      if (
        connKind === 'screen' &&
        mapping.screenIdentity !== undefined &&
        mapping.screenIdentity === participantIdentity
      ) {
        return { userId: peerUserId, mapping };
      }
    }
    return null;
  }

  function resolvePolicySource(
    connKind: LiveKitConnectionKind,
    pub: MediaRemoteTrackPublication,
  ): RemotePublicationSource {
    if (pub.kind === 'audio' || pub.source === 'microphone') return 'audio';
    if (connKind === 'screen' || pub.source === 'screen_share') return 'screen';
    return 'camera';
  }

  function computePublicationEligibility(
    connKind: LiveKitConnectionKind,
    pub: MediaRemoteTrackPublication,
  ): { eligible: boolean; visible: boolean } {
    const conn = connKind === 'av' ? avConnection : screenConnection;
    if (!conn || !conn.permissions.canSubscribe) {
      return { eligible: false, visible: false };
    }
    if (connKind === 'screen' && role === 'watch') {
      return { eligible: false, visible: false };
    }
    if (connKind === 'av' && pub.source === 'screen_share') {
      return { eligible: false, visible: false };
    }

    const peer = findPeerForPublication(connKind, pub.participantIdentity);
    if (!peer) {
      return { eligible: false, visible: false };
    }

    const visible = visibleRemoteUserIds.has(peer.userId);
    if (connKind === 'screen') {
      return { eligible: peer.mapping.sources.has('screen_share'), visible };
    }
    if (pub.kind === 'audio' || pub.source === 'microphone') {
      return { eligible: peer.mapping.sources.has('microphone'), visible };
    }
    return { eligible: peer.mapping.sources.has('camera'), visible };
  }

  function syncPublication(record: TrackedPublicationRecord): void {
    const { eligible, visible } = computePublicationEligibility(record.connKind, record.publication);
    visibilityPolicy.upsertPublication({
      id: record.policyId,
      source: resolvePolicySource(record.connKind, record.publication),
      eligible,
      visible,
    });
  }

  function reconcileAllPublications(filterKind?: LiveKitConnectionKind): void {
    for (const record of publicationsByPolicyId.values()) {
      if (!filterKind || record.connKind === filterKind) {
        syncPublication(record);
      }
    }
  }

  function isRoomDeletedReason(reason?: string): boolean {
    return reason === '5' || reason === 'ROOM_DELETED';
  }

  function syncConnectedStatus(): void {
    if (!initialConnectsDone || reconnectingKinds.size > 0) return;
    hadTransportOutage = false;
    // The main room was deleted: only media:rejoin or the retry timeout may end this state.
    if (!avConnection) return;
    clearRetryTimer();
    status = 'connected';
    errorCode = null;
    localDevices.enter({ role, inCall: true });
    notify();
  }

  function startRetryTimeout(gen: number): void {
    if (retryTimerHandle !== null) return;
    retryTimerHandle = timers.setTimeout(() => {
      retryTimerHandle = null;
      if (disposed || gen !== callGeneration) return;
      stopCallOnTerminalEvent('timed_out', true);
      errorCode = 'RETRY_TIMEOUT';
      notify();
    }, RETRY_TIMEOUT_MS);
  }

  function wireConnectionEvents(
    conn: MediaRoomConnection,
    connKind: LiveKitConnectionKind,
    gen: number,
  ): Array<() => void> {
    const unsubs: Array<() => void> = [];

    unsubs.push(
      conn.on('participantPermissionsChanged', (perms) => {
        if (disposed || gen !== callGeneration) return;
        if (connKind === 'av') {
          canSubscribeAv = perms.canSubscribe;
        } else {
          canSubscribeScreen = perms.canSubscribe;
        }
        reconcileAllPublications(connKind);
      }),
    );

    unsubs.push(
      conn.on('audioPlaybackStatusChanged', (canPlayback) => {
        if (disposed || gen !== callGeneration || connKind !== 'av') return;
        audioPlaybackBlocked = !canPlayback;
        notify();
      }),
    );

    unsubs.push(
      conn.on('trackPublished', (pub) => {
        if (disposed || gen !== callGeneration) return;
        const policyId = `${connKind}:${pub.trackSid}`;
        const record: TrackedPublicationRecord = { policyId, connKind, publication: pub };
        publicationsByPolicyId.set(policyId, record);
        syncPublication(record);
      }),
    );

    unsubs.push(
      conn.on('trackUnpublished', (pub) => {
        if (disposed || gen !== callGeneration) return;
        const policyId = `${connKind}:${pub.trackSid}`;
        publicationsByPolicyId.delete(policyId);
        visibilityPolicy.removePublication(policyId);
        if (subscribedTracks.delete(policyId)) {
          notify();
        }
      }),
    );

    unsubs.push(
      conn.on('trackSubscribed', (pub) => {
        if (disposed || gen !== callGeneration) return;
        const policyId = `${connKind}:${pub.trackSid}`;
        subscribedTracks.set(policyId, pub);
        notify();
      }),
    );

    unsubs.push(
      conn.on('trackUnsubscribed', (pub) => {
        if (disposed || gen !== callGeneration) return;
        const policyId = `${connKind}:${pub.trackSid}`;
        if (subscribedTracks.delete(policyId)) {
          notify();
        }
      }),
    );

    unsubs.push(
      conn.on('reconnecting', () => {
        if (disposed || gen !== callGeneration) return;
        hadTransportOutage = true;
        reconnectingKinds.add(connKind);
        stopAllCaptures();
        localDevices.handleReconnect();
        void avConnection?.unpublishAllLocalTracks();
        void screenConnection?.unpublishAllLocalTracks();
        status = 'reconnecting';
        startRetryTimeout(gen);
        notify();
      }),
    );

    unsubs.push(
      conn.on('reconnected', () => {
        if (disposed || gen !== callGeneration) return;
        reconnectingKinds.delete(connKind);
        syncConnectedStatus();
        notify();
      }),
    );

    unsubs.push(
      conn.on('disconnected', (reason) => {
        if (disposed || gen !== callGeneration) return;
        if (conn !== avConnection && conn !== screenConnection) return;
        if (conn === avConnection && screenConnection !== null && isRoomDeletedReason(reason)) {
          stopAllCaptures();
          for (const unsub of avUnsubs) unsub();
          avUnsubs = [];
          conn.stopRetries();
          staleConnections.add(conn);
          avConnection = null;
          canSubscribeAv = false;
          audioPlaybackBlocked = false;
          for (const [policyId, record] of [...publicationsByPolicyId.entries()]) {
            if (record.connKind === 'av') {
              publicationsByPolicyId.delete(policyId);
              visibilityPolicy.removePublication(policyId);
              subscribedTracks.delete(policyId);
            }
          }
          status = 'reconnecting';
          startRetryTimeout(gen);
          notify();
          return;
        }
        if (!isRoomDeletedReason(reason)) {
          hadTransportOutage = true;
        }
        stopCallOnTerminalEvent('failed', true, { keepGrant: true });
        errorCode = 'DISCONNECTED';
        notify();
      }),
    );

    return unsubs;
  }

  function applyMediaState(payload: MediaState): boolean {
    const existing = peersByUserId.get(payload.userId);
    if (existing && payload.revision <= existing.lastRevision) {
      return false;
    }
    peersByUserId.set(payload.userId, {
      identity: payload.identity,
      screenIdentity: payload.screenIdentity,
      sources: new Set(payload.sources),
      lastRevision: payload.revision,
    });
    return true;
  }

  function ingestExistingPublications(
    conn: MediaRoomConnection | null,
    connKind: LiveKitConnectionKind,
  ): void {
    const existing = conn?.getRemotePublications?.();
    if (!existing) return;
    for (const pub of existing) {
      const policyId = `${connKind}:${pub.trackSid}`;
      if (!publicationsByPolicyId.has(policyId)) {
        publicationsByPolicyId.set(policyId, { policyId, connKind, publication: pub });
      }
    }
  }

  async function issueJoinRequest(
    gen: number,
    expectedMinEpoch?: number,
  ): Promise<RoomMediaActionResult> {
    initialConnectsDone = false;
    if (!socket.connected) {
      status = 'failed';
      errorCode = 'INVALID_STATE';
      seatIntact = true;
      notify();
      return { ok: false, errorCode: 'INVALID_STATE' };
    }

    const requestId = createRequestId();
    pendingJoinAck = true;
    const ack = await emitSocket<MediaJoin>('media:join', { roomId, requestId });

    if (disposed || gen !== callGeneration) {
      if (ack.ok && ack.data) {
        if (!disposed && ack.data.grantId === grantId) {
          // Current call already holds this grant.
        } else if (!disposed && pendingJoinAck) {
          heldAbandonedGrants.set(ack.data.grantId, ack.data.mediaEpoch);
        } else {
          releaseGrant(ack.data.grantId, ack.data.mediaEpoch);
        }
      }
      return { ok: false, errorCode: 'cancelled' };
    }

    pendingJoinAck = false;

    if (!ack.ok || !ack.data) {
      flushHeldAbandonedGrants(grantId);
      status = 'failed';
      errorCode = ack.ok ? 'INVALID_STATE' : ack.code;
      seatIntact = true;
      notify();
      return { ok: false, errorCode };
    }

    const data = ack.data;
    if (expectedMinEpoch !== undefined && data.mediaEpoch < expectedMinEpoch) {
      flushHeldAbandonedGrants(data.grantId);
      releaseGrant(data.grantId, data.mediaEpoch);
      status = 'failed';
      errorCode = 'INVALID_STATE';
      seatIntact = true;
      notify();
      return { ok: false, errorCode: 'INVALID_STATE' };
    }

    grantId = data.grantId;
    mediaEpoch = data.mediaEpoch;
    flushHeldAbandonedGrants(data.grantId);
    lastSourceRevision.microphone = 0;
    lastSourceRevision.camera = 0;
    lastSourceRevision.screen_share = 0;
    retriesStopped = false;
    revocationPending = false;
    errorCode = null;
    reconnectingKinds.clear();

    const bufferedForEpoch = bufferedStatesByEpoch.get(data.mediaEpoch);
    if (bufferedForEpoch) {
      for (const bufferedState of bufferedForEpoch.values()) {
        applyMediaState(bufferedState);
      }
    }
    for (const epoch of [...bufferedStatesByEpoch.keys()]) {
      if (epoch <= data.mediaEpoch) {
        bufferedStatesByEpoch.delete(epoch);
      }
    }

    const av = createConnection('av', {
      maxRetryDurationMs: RETRY_TIMEOUT_MS,
      shouldRetry: () => !disposed && !retriesStopped && gen === callGeneration,
    });
    const localAvUnsubs = wireConnectionEvents(av, 'av', gen);
    avConnection = av;
    avUnsubs = localAvUnsubs;

    let screen: MediaRoomConnection | null = null;
    let localScreenUnsubs: Array<() => void> = [];
    if (role === 'seated' && data.screen) {
      screen = createConnection('screen', {
        maxRetryDurationMs: RETRY_TIMEOUT_MS,
        shouldRetry: () => !disposed && !retriesStopped && gen === callGeneration,
      });
      localScreenUnsubs = wireConnectionEvents(screen, 'screen', gen);
      screenConnection = screen;
      screenUnsubs = localScreenUnsubs;
    }

    try {
      await pendingDisconnectPromise;
      if (disposed || gen !== callGeneration) {
        cleanupLocalConnections([av, screen], [...localAvUnsubs, ...localScreenUnsubs]);
        return { ok: false, errorCode: 'cancelled' };
      }

      await av.connect(data.url, data.token, { autoSubscribe: false });
      if (disposed || gen !== callGeneration) {
        cleanupLocalConnections([av, screen], [...localAvUnsubs, ...localScreenUnsubs]);
        return { ok: false, errorCode: 'cancelled' };
      }

      if (screen && data.screen) {
        await screen.connect(data.screen.url, data.screen.token, { autoSubscribe: false });
        if (disposed || gen !== callGeneration) {
          cleanupLocalConnections([av, screen], [...localAvUnsubs, ...localScreenUnsubs]);
          return { ok: false, errorCode: 'cancelled' };
        }
      }
    } catch {
      if (disposed || gen !== callGeneration) {
        cleanupLocalConnections([av, screen], [...localAvUnsubs, ...localScreenUnsubs]);
        return { ok: false, errorCode: 'cancelled' };
      }
      teardownConnections(false);
      status = 'failed';
      errorCode = 'CONNECT_FAILED';
      seatIntact = true;
      notify();
      return { ok: false, errorCode: 'CONNECT_FAILED' };
    }

    initialConnectsDone = true;
    if (avConnection === av) {
      canSubscribeAv = av.permissions.canSubscribe;
      audioPlaybackBlocked = !av.canPlaybackAudio;
      ingestExistingPublications(av, 'av');
    }
    canSubscribeScreen = screen?.permissions.canSubscribe ?? false;
    ingestExistingPublications(screen, 'screen');
    reconcileAllPublications();
    syncConnectedStatus();
    return { ok: true };
  }

  function stopCallOnTerminalEvent(
    nextStatus: RoomMediaClientStatus,
    nextSeatIntact: boolean,
    terminalOptions?: { keepGrant?: boolean },
  ): void {
    callGeneration += 1;
    pendingJoinAck = false;
    initialConnectsDone = false;
    retriesStopped = true;
    reconnectingKinds.clear();
    bufferedStatesByEpoch.clear();
    clearRetryTimer();
    stopAllCaptures();
    clearRemoteTracking();
    teardownConnections(false);
    localDevices.leave();
    if (!terminalOptions?.keepGrant) {
      grantId = null;
      mediaEpoch = null;
    }
    flushHeldAbandonedGrants(grantId);
    status = nextStatus;
    seatIntact = nextSeatIntact;
    notify();
  }

  // Socket event handlers
  const onMediaState = (raw: unknown) => {
    if (disposed) return;
    const payload = raw as MediaState;
    if (payload.roomId !== roomId || payload.sessionId !== sessionId) {
      return;
    }
    if (mediaEpoch === null) {
      let epochMap = bufferedStatesByEpoch.get(payload.mediaEpoch);
      if (!epochMap) {
        epochMap = new Map();
        bufferedStatesByEpoch.set(payload.mediaEpoch, epochMap);
      }
      const existingBuffered = epochMap.get(payload.userId);
      if (!existingBuffered || payload.revision > existingBuffered.revision) {
        epochMap.set(payload.userId, payload);
      }
      return;
    }
    if (payload.mediaEpoch !== mediaEpoch) {
      return;
    }
    if (applyMediaState(payload)) {
      reconcileAllPublications();
      notify();
    }
  };

  const onMediaSourceStatus = (raw: unknown) => {
    if (disposed) return;
    const payload = raw as {
      roomId: string;
      grantId: string;
      mediaEpoch: number;
      source: MediaSource;
      status: 'pending' | 'active' | 'stopped';
      revision?: number;
    };
    if (
      payload.roomId !== roomId ||
      payload.grantId !== grantId ||
      payload.mediaEpoch !== mediaEpoch
    ) {
      return;
    }
    if (typeof payload.revision === 'number') {
      if (payload.revision <= lastSourceRevision[payload.source]) {
        return;
      }
      lastSourceRevision[payload.source] = payload.revision;
    }
    if (payload.status === 'active') {
      const current = sources[payload.source];
      if (current.status === 'pending' || current.status === 'active') {
        sources[payload.source] = { status: 'active', errorCode: null };
        notify();
      }
      return;
    }
    if (payload.status === 'stopped') {
      stopSourceCapture(payload.source);
      const conn = payload.source === 'screen_share' ? screenConnection : avConnection;
      void conn?.unpublishTrack(payload.source);
      notify();
    }
  };

  const onMediaRejoin = (raw: unknown) => {
    if (disposed) return;
    const payload = raw as {
      roomId: string;
      grantId: string;
      mediaEpoch: number;
      nextMediaEpoch: number;
    };
    if (
      payload.roomId !== roomId ||
      !grantId ||
      mediaEpoch === null ||
      payload.grantId !== grantId ||
      payload.mediaEpoch !== mediaEpoch ||
      payload.nextMediaEpoch <= payload.mediaEpoch
    ) {
      return;
    }

    clearRetryTimer();
    reconnectingKinds.clear();
    stopAllCaptures();
    clearRemoteTracking();
    teardownConnections(false);
    localDevices.leave();

    grantId = null;
    mediaEpoch = null;
    if (!socket.connected) {
      status = 'failed';
      errorCode = 'INVALID_STATE';
      seatIntact = true;
      notify();
      return;
    }
    status = 'joining';
    callGeneration += 1;
    notify();
    void issueJoinRequest(callGeneration, payload.nextMediaEpoch);
  };

  const onMediaRevoked = (raw: unknown) => {
    if (disposed) return;
    const payload = raw as {
      roomId: string;
      grantId: string;
      mediaEpoch: number;
      pending: boolean;
    };
    if (
      payload.roomId === roomId &&
      pendingLeaveGrants.get(payload.grantId) === payload.mediaEpoch
    ) {
      if (!payload.pending) {
        pendingLeaveGrants.delete(payload.grantId);
        if (
          grantId === null &&
          status === 'idle' &&
          pendingLeaveGrants.size === 0 &&
          revocationPending
        ) {
          revocationPending = false;
          notify();
        }
      } else if (grantId === null && status === 'idle') {
        revocationPending = true;
        notify();
      }
      return;
    }
    if (
      payload.roomId !== roomId ||
      payload.grantId !== grantId ||
      payload.mediaEpoch !== mediaEpoch
    ) {
      return;
    }
    if (payload.pending === false && hadTransportOutage) {
      hadTransportOutage = false;
      revocationPending = false;
      stopCallOnTerminalEvent('failed', true);
      errorCode = 'MEDIA_UNAVAILABLE';
      notify();
      return;
    }
    revocationPending = payload.pending;
    if (status !== 'revoked') {
      stopCallOnTerminalEvent('revoked', true, { keepGrant: true });
    } else {
      notify();
    }
  };

  const onMemberRemoved = (raw: unknown) => {
    if (disposed) return;
    const payload = raw as { roomId: string; userId: string };
    if (payload.roomId !== roomId || payload.userId !== userId) return;
    stopCallOnTerminalEvent('failed', false);
  };

  const onRoomClosed = (raw: unknown) => {
    if (disposed) return;
    const payload = raw as { roomId: string };
    if (payload.roomId !== roomId) return;
    stopCallOnTerminalEvent('failed', seatIntact);
  };

  const onWatchEnded = (raw: unknown) => {
    if (disposed) return;
    const payload = raw as { roomId: string };
    if (payload.roomId !== roomId) return;
    stopCallOnTerminalEvent('failed', seatIntact);
  };

  const onSocketDisconnect = () => {
    if (disposed) return;
    stopCallOnTerminalEvent('failed', seatIntact);
  };

  socket.on('media:state', onMediaState);
  socket.on('media:source-status', onMediaSourceStatus);
  socket.on('media:rejoin', onMediaRejoin);
  socket.on('media:revoked', onMediaRevoked);
  socket.on('member:removed', onMemberRemoved);
  socket.on('room:closed', onRoomClosed);
  socket.on('room:watch-ended', onWatchEnded);
  socket.on('disconnect', onSocketDisconnect);

  async function authorizeAndPublish(
    source: MediaSource,
    track: LocalMediaTrackLike,
    conn: MediaRoomConnection | null,
    gen: number,
  ): Promise<RoomMediaActionResult> {
    if (!grantId || mediaEpoch === null || !conn) {
      stopSourceCapture(source);
      return { ok: false, errorCode: 'INVALID_STATE' };
    }
    if (track.readyState === 'ended') {
      stopSourceCapture(source);
      return { ok: false, errorCode: 'cancelled' };
    }

    const token = ++pendingSourceTokens[source];
    sources[source] = { status: 'pending', errorCode: null };
    notify();

    const ack = await emitSocket<MediaSourceResult>('media:source', {
      roomId,
      grantId,
      mediaEpoch,
      requestId: createRequestId(),
      source,
      enabled: true,
    });

    if (
      disposed ||
      gen !== callGeneration ||
      token !== pendingSourceTokens[source] ||
      status !== 'connected'
    ) {
      return { ok: false, errorCode: 'cancelled' };
    }

    if (track.readyState === 'ended') {
      stopSourceCapture(source);
      return { ok: false, errorCode: 'cancelled' };
    }

    if (!ack.ok) {
      stopSourceCapture(source);
      sources[source] = { status: 'off', errorCode: ack.code };
      notify();
      return { ok: false, errorCode: ack.code };
    }

    if (typeof ack.data?.revision === 'number') {
      lastSourceRevision[source] = Math.max(lastSourceRevision[source], ack.data.revision);
    }

    try {
      await conn.publishTrack(track, source);
    } catch {
      if (!disposed && gen === callGeneration && token === pendingSourceTokens[source]) {
        stopSourceCapture(source);
        sources[source] = { status: 'off', errorCode: 'PUBLISH_FAILED' };
        notify();
        void conn.unpublishTrack(source, track);
        if (grantId && mediaEpoch !== null && socket.connected) {
          void emitSocket('media:source', {
            roomId,
            grantId,
            mediaEpoch,
            requestId: createRequestId(),
            source,
            enabled: false,
          });
        }
        return { ok: false, errorCode: 'PUBLISH_FAILED' };
      }
      track.stop();
      void conn.unpublishTrack(source, track);
      return { ok: false, errorCode: 'cancelled' };
    }

    if (
      disposed ||
      gen !== callGeneration ||
      token !== pendingSourceTokens[source] ||
      status !== 'connected'
    ) {
      track.stop();
      void conn.unpublishTrack(source, track);
      return { ok: false, errorCode: 'cancelled' };
    }

    const nextStatus =
      sources[source].status === 'active' || ack.data?.status === 'active'
        ? 'active'
        : 'pending';
    sources[source] = {
      status: nextStatus,
      errorCode: null,
    };
    notify();
    return { ok: true };
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getPeers(): Record<
      string,
      {
        sources: MediaSource[];
        videoTrack?: MediaStreamTrack | null;
        screenTrack?: MediaStreamTrack | null;
      }
    > {
      const result: Record<
        string,
        {
          sources: MediaSource[];
          videoTrack?: MediaStreamTrack | null;
          screenTrack?: MediaStreamTrack | null;
        }
      > = {};
      for (const [peerUserId, mapping] of peersByUserId.entries()) {
        let videoTrack: MediaStreamTrack | null = null;
        let screenTrackForPeer: MediaStreamTrack | null = null;
        for (const pub of subscribedTracks.values()) {
          if (!pub.mediaStreamTrack) continue;
          if (
            pub.participantIdentity === mapping.identity &&
            pub.source === 'camera' &&
            mapping.sources.has('camera')
          ) {
            videoTrack = pub.mediaStreamTrack;
          } else if (
            mapping.screenIdentity &&
            pub.participantIdentity === mapping.screenIdentity &&
            pub.source === 'screen_share' &&
            mapping.sources.has('screen_share')
          ) {
            screenTrackForPeer = pub.mediaStreamTrack;
          }
        }
        result[peerUserId] = {
          sources: Array.from(mapping.sources),
          videoTrack,
          screenTrack: screenTrackForPeer,
        };
      }
      return result;
    },

    getRemoteAudioTracks(): MediaStreamTrack[] {
      const tracks: MediaStreamTrack[] = [];
      for (const pub of subscribedTracks.values()) {
        if (pub.kind === 'audio' && pub.mediaStreamTrack) {
          tracks.push(pub.mediaStreamTrack);
        }
      }
      return tracks;
    },

    getLocalPreviewTrack(): MediaStreamTrack | null {
      return (localDevices.getState().camera.previewTrack as unknown as MediaStreamTrack | null) ?? null;
    },

    getLocalCameraTrack(): MediaStreamTrack | null {
      return (localDevices.getState().camera.sharedTrack as unknown as MediaStreamTrack | null) ?? null;
    },

    getLocalScreenTrack(): MediaStreamTrack | null {
      return (screenTrack as unknown as MediaStreamTrack | null) ?? null;
    },

    getState(): RoomMediaClientState {
      return {
        status,
        grantId,
        mediaEpoch,
        seatIntact,
        errorCode,
        revocationPending,
        canSubscribeAv,
        canSubscribeScreen,
        audioPlaybackBlocked,
        sources: {
          microphone: { ...sources.microphone },
          camera: { ...sources.camera },
          screen_share: { ...sources.screen_share },
        },
      };
    },

    async joinCall(input: { userGesture: boolean }): Promise<RoomMediaActionResult> {
      if (disposed || !input.userGesture) {
        return { ok: false };
      }
      if (!socket.connected || status === 'joining') {
        return { ok: false, errorCode: 'INVALID_STATE' };
      }

      clearRetryTimer();
      reconnectingKinds.clear();
      stopAllCaptures();
      clearRemoteTracking();
      teardownConnections(false);
      localDevices.leave();

      grantId = null;
      mediaEpoch = null;
      hadTransportOutage = false;
      status = 'joining';
      errorCode = null;
      revocationPending = false;
      callGeneration += 1;
      notify();
      return issueJoinRequest(callGeneration);
    },

    async leaveCall(): Promise<void> {
      if (disposed) return;
      const prevGrantId = grantId;
      const prevEpoch = mediaEpoch;

      callGeneration += 1;
      pendingJoinAck = false;
      initialConnectsDone = false;
      retriesStopped = true;
      reconnectingKinds.clear();
      bufferedStatesByEpoch.clear();
      clearRetryTimer();
      stopAllCaptures();
      clearRemoteTracking();
      teardownConnections(false);
      localDevices.leave();

      grantId = null;
      mediaEpoch = null;
      hadTransportOutage = false;
      flushHeldAbandonedGrants();
      status = 'idle';
      errorCode = null;
      revocationPending = false;
      notify();

      if (prevGrantId && prevEpoch !== null && socket.connected) {
        pendingLeaveGrants.set(prevGrantId, prevEpoch);
        void emitSocket<{ status: 'pending' | 'stopped'; revision: number }>('media:leave', {
          roomId,
          grantId: prevGrantId,
          mediaEpoch: prevEpoch,
          requestId: createRequestId(),
        }).then((ack) => {
          if (disposed || !pendingLeaveGrants.has(prevGrantId)) {
            return;
          }
          if (ack.ok && ack.data?.status === 'pending') {
            if (grantId === null && status === 'idle') {
              revocationPending = true;
              notify();
            }
          } else {
            pendingLeaveGrants.delete(prevGrantId);
            if (
              grantId === null &&
              status === 'idle' &&
              pendingLeaveGrants.size === 0 &&
              revocationPending
            ) {
              revocationPending = false;
              notify();
            }
          }
        });
      }
    },

    async enableMic(input: { userGesture: boolean }): Promise<RoomMediaActionResult> {
      if (disposed || role !== 'seated' || status !== 'connected' || !input.userGesture) {
        return { ok: false };
      }
      if (
        sources.microphone.status === 'requesting' ||
        sources.microphone.status === 'pending' ||
        sources.microphone.status === 'active'
      ) {
        return {
          ok: false,
          errorCode: sources.microphone.status === 'requesting' ? 'already_requesting' : 'already_active',
        };
      }
      const gen = callGeneration;
      const token = ++pendingSourceTokens.microphone;
      const prevMicState = sources.microphone;
      sources.microphone = { status: 'requesting', errorCode: null };
      notify();
      const res = await localDevices.requestMic({ userGesture: input.userGesture });
      if (
        disposed ||
        gen !== callGeneration ||
        token !== pendingSourceTokens.microphone ||
        status !== 'connected'
      ) {
        if (res.ok) {
          res.track.stop();
        }
        return { ok: false, errorCode: 'cancelled' };
      }
      if (!res.ok) {
        if (res.reason === 'already_active' || res.reason === 'already_requesting') {
          sources.microphone = prevMicState;
          notify();
          return { ok: false, errorCode: res.reason };
        }
        const code = res.reason === 'error' ? res.error.code : res.reason;
        sources.microphone = { status: 'off', errorCode: code };
        notify();
        return { ok: false, errorCode: code };
      }
      return authorizeAndPublish('microphone', res.track, avConnection, gen);
    },

    async previewCamera(input: { userGesture: boolean }): Promise<RoomMediaActionResult> {
      if (disposed || role !== 'seated' || status !== 'connected' || !input.userGesture) {
        return { ok: false };
      }
      if (
        sources.camera.status === 'requesting' ||
        sources.camera.status === 'previewing' ||
        sources.camera.status === 'pending' ||
        sources.camera.status === 'active'
      ) {
        return {
          ok: false,
          errorCode: sources.camera.status === 'requesting' ? 'already_requesting' : 'already_active',
        };
      }
      const gen = callGeneration;
      const token = ++pendingSourceTokens.camera;
      const prevCameraState = sources.camera;
      sources.camera = { status: 'requesting', errorCode: null };
      notify();
      const res = await localDevices.requestCameraPreview({ userGesture: input.userGesture });
      if (
        disposed ||
        gen !== callGeneration ||
        token !== pendingSourceTokens.camera ||
        status !== 'connected'
      ) {
        if (res.ok) {
          res.track.stop();
        }
        return { ok: false, errorCode: 'cancelled' };
      }
      if (!res.ok) {
        if (res.reason === 'already_active' || res.reason === 'already_requesting') {
          sources.camera = prevCameraState;
          notify();
          return { ok: false, errorCode: res.reason };
        }
        const code = res.reason === 'error' ? res.error.code : res.reason;
        sources.camera = { status: 'off', errorCode: code };
        notify();
        return { ok: false, errorCode: code };
      }
      sources.camera = { status: 'previewing', errorCode: null };
      notify();
      return { ok: true };
    },

    cancelCameraPreview(): void {
      if (disposed) return;
      stopSourceCapture('camera');
      notify();
    },

    async shareCamera(input: { userGesture: boolean }): Promise<RoomMediaActionResult> {
      if (disposed || role !== 'seated' || status !== 'connected' || !input.userGesture) {
        return { ok: false };
      }
      if (sources.camera.status === 'pending' || sources.camera.status === 'active') {
        return { ok: false, errorCode: 'already_active' };
      }
      if (sources.camera.status === 'requesting') {
        return { ok: false, errorCode: 'already_requesting' };
      }
      if (sources.camera.status !== 'previewing') {
        return { ok: false, errorCode: 'not_previewing' };
      }
      const gen = callGeneration;
      const res = localDevices.shareCamera({ userGesture: input.userGesture });
      if (!res.ok) {
        const code = res.reason === 'error' ? res.error.code : res.reason;
        sources.camera = { status: 'off', errorCode: code };
        notify();
        return { ok: false, errorCode: code };
      }
      return authorizeAndPublish('camera', res.track, avConnection, gen);
    },

    async startScreenShare(input: { userGesture: boolean }): Promise<RoomMediaActionResult> {
      if (
        disposed ||
        role !== 'seated' ||
        status !== 'connected' ||
        !input.userGesture ||
        !displayMedia ||
        !screenConnection
      ) {
        return { ok: false };
      }
      if (sources.screen_share.status === 'requesting') {
        return { ok: false, errorCode: 'already_requesting' };
      }
      if (sources.screen_share.status === 'pending' || sources.screen_share.status === 'active') {
        return { ok: false, errorCode: 'already_active' };
      }

      const gen = callGeneration;
      const token = ++pendingSourceTokens.screen_share;
      sources.screen_share = { status: 'requesting', errorCode: null };
      notify();

      let stream: LocalMediaStreamLike;
      try {
        // Invoke display picker synchronously inside the user gesture before any socket emit.
        stream = await displayMedia.getDisplayMedia({ video: true, audio: false });
      } catch {
        if (gen === callGeneration && token === pendingSourceTokens.screen_share) {
          sources.screen_share = { status: 'off', errorCode: 'denied' };
          notify();
        }
        return { ok: false, errorCode: 'denied' };
      }

      const videoTrack = stream.getTracks().find((t) => t.kind === 'video');
      for (const track of stream.getTracks()) {
        if (track !== videoTrack) {
          track.stop();
        }
      }

      if (
        !videoTrack ||
        disposed ||
        gen !== callGeneration ||
        token !== pendingSourceTokens.screen_share ||
        status !== 'connected'
      ) {
        videoTrack?.stop();
        if (gen === callGeneration && token === pendingSourceTokens.screen_share) {
          sources.screen_share = { status: 'off', errorCode: 'cancelled' };
          notify();
        }
        return { ok: false, errorCode: 'cancelled' };
      }

      detachScreenTrack(true);
      screenTrack = videoTrack;
      screenTrackEndedListener = () => {
        if (screenTrack !== videoTrack) return;
        pendingSourceTokens.screen_share += 1;
        detachScreenTrack(false);
        sources.screen_share = { status: 'off', errorCode: null };
        notify();
        void screenConnection?.unpublishTrack('screen_share');
        if (!disposed && gen === callGeneration && grantId && mediaEpoch !== null && socket.connected) {
          void emitSocket('media:source', {
            roomId,
            grantId,
            mediaEpoch,
            requestId: createRequestId(),
            source: 'screen_share',
            enabled: false,
          });
        }
      };
      videoTrack.addEventListener('ended', screenTrackEndedListener);

      return authorizeAndPublish('screen_share', videoTrack, screenConnection, gen);
    },

    async cancelPendingSource(source: MediaSource): Promise<void> {
      if (disposed) return;
      stopSourceCapture(source);
      notify();
      const conn = source === 'screen_share' ? screenConnection : avConnection;
      void conn?.unpublishTrack(source);
      if (grantId && mediaEpoch !== null && socket.connected) {
        void emitSocket('media:source', {
          roomId,
          grantId,
          mediaEpoch,
          requestId: createRequestId(),
          source,
          enabled: false,
        });
      }
    },

    setVisibleRemoteUsers(userIds: readonly string[]): void {
      if (disposed) return;
      visibleRemoteUserIds = new Set(userIds);
      reconcileAllPublications();
    },

    async resumeAudio(input: { userGesture: boolean }): Promise<boolean> {
      const av = avConnection;
      if (disposed || !input.userGesture || !av) {
        return false;
      }
      await av.startAudio();
      if (disposed || avConnection !== av) {
        return false;
      }
      audioPlaybackBlocked = !av.canPlaybackAudio;
      notify();
      return true;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      callGeneration += 1;
      pendingJoinAck = false;
      initialConnectsDone = false;
      retriesStopped = true;
      reconnectingKinds.clear();
      bufferedStatesByEpoch.clear();
      clearRetryTimer();
      stopAllCaptures();
      clearRemoteTracking();
      localDevices.dispose();
      visibilityPolicy.dispose();
      teardownConnections(true);
      pendingLeaveGrants.clear();
      flushHeldAbandonedGrants();
      socket.off('media:state', onMediaState);
      socket.off('media:source-status', onMediaSourceStatus);
      socket.off('media:rejoin', onMediaRejoin);
      socket.off('media:revoked', onMediaRevoked);
      socket.off('member:removed', onMemberRemoved);
      socket.off('room:closed', onRoomClosed);
      socket.off('room:watch-ended', onWatchEnded);
      socket.off('disconnect', onSocketDisconnect);
    },
  };
}
