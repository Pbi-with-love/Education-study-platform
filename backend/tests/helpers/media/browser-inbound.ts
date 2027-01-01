import type { createInboundLedger, InboundSample } from './inbound-ledger.ts';

type Counters = ReturnType<ReturnType<typeof createInboundLedger>['read']>;

interface ReceiverObservation {
  track: MediaStreamTrack;
  id: string;
  retiring: boolean;
  retired: boolean;
  finalMissing: boolean;
  last: Counters;
  history: Counters;
  idleProven: boolean;
  receivingObserved: boolean;
}

interface NativeObservation {
  receivers: ReceiverObservation[];
  inboundTrackIds: string[];
  currentTrackIds: string[];
  unattributedRtp: boolean;
  complete: boolean;
}

declare global {
  interface Window {
    fixtureInbound: {
      sample: () => Promise<NativeObservation>;
      resume: (track: MediaStreamTrack) => void;
      retire: (track: MediaStreamTrack) => void;
      unresolvedReceiverIds: typeof unresolvedReceiverIds;
    };
    fixtureReconnectEvents: string[];
    interruptFixtureSignal: () => void;
  }
}

// Installed before the SDK. It observes native receivers without controlling subscriptions.
export function setupBrowserInbound(createLedger: typeof createInboundLedger,
  findUnresolved: typeof unresolvedReceiverIds) {
  const ledger = createLedger();
  const receivers = new Map<MediaStreamTrack, {
    connection: RTCPeerConnection; receiver: RTCRtpReceiver; observation: ReceiverObservation;
  }>();
  const connections = new Set<RTCPeerConnection>();
  const offeredPlaceholders = new Set<RTCRtpReceiver>();
  const inboundTrackIds = new Set<string>();
  let unattributedRtp = false;
  let pending: Promise<NativeObservation> | undefined;

  const capture = async (connection: RTCPeerConnection, receiver: RTCRtpReceiver, observation: ReceiverObservation) => {
    if (observation.retired) return;
    const reports: InboundSample[] = [];
    try {
      (await receiver.getStats()).forEach((report) => {
        if (report.type === 'inbound-rtp' && report.trackIdentifier === observation.track.id) {
          reports.push({ id: report.id, bytes: report.bytesReceived,
            frames: report.framesDecoded, energy: report.totalAudioEnergy });
        }
      });
    } catch {
      // A receiver without an available report stays unknown.
    }
    // Idle coverage requires a known preallocated slot and a native source check.
    // Once media is observed, classification must come from the SDK and RTP counters.
    observation.idleProven = false;
    try {
      observation.receivingObserved ||= !observation.track.muted || reports.length > 0
        || receiver.getSynchronizationSources().length > 0 || receiver.getContributingSources().length > 0;
      observation.idleProven = offeredPlaceholders.has(receiver) && !observation.receivingObserved
        && !observation.retiring && observation.track.readyState === 'live' && connection.connectionState !== 'closed';
    } catch {
      // An unavailable native source inventory cannot qualify an idle slot.
    }
    const kind = observation.track.kind === 'audio' ? 'audio' : 'video';
    ledger.sample(observation.id, kind, reports);
    const latest = ledger.read(observation.id);
    for (const metric of ['bytes', 'frames', 'energy'] as const) {
      if (latest[metric] !== null) observation.history[metric] = latest[metric];
    }
    if (observation.track.readyState === 'ended' || observation.retiring || connection.connectionState === 'closed') {
      observation.finalMissing = latest.bytes === null || latest.frames === null;
      observation.retired = true;
      observation.last = { ...observation.history };
    } else {
      observation.last = latest;
    }
  };

  const inventory = async (connection: RTCPeerConnection) => {
    const current: string[] = [];
    if (connection.connectionState === 'closed') return current;
    try {
      (await connection.getStats()).forEach((report) => {
        if (report.type !== 'inbound-rtp') return;
        if (typeof report.trackIdentifier === 'string') {
          inboundTrackIds.add(report.trackIdentifier);
          current.push(report.trackIdentifier);
        } else {
          unattributedRtp = true;
        }
      });
      return current;
    } catch {
      return null;
    }
  };

  const sample = () => {
    pending ??= Promise.all([
      Promise.all([...receivers.values()].map(({ connection, receiver, observation }) =>
        capture(connection, receiver, observation))),
      Promise.all([...connections].map(inventory)),
    ]).then(([, inventories]) => ({
      receivers: [...receivers.values()].map(({ observation }) => observation),
      inboundTrackIds: [...inboundTrackIds], currentTrackIds: inventories.flatMap((ids) => ids ?? []), unattributedRtp,
      complete: inventories.length > 0 && inventories.every((ids) => ids !== null),
    })).finally(() => { pending = undefined; });
    return pending;
  };

  window.fixtureInbound = {
    sample,
    unresolvedReceiverIds: findUnresolved,
    resume(track) {
      const entry = receivers.get(track);
      if (!entry) return;
      // The SFU can reuse a negotiated transceiver after unpublish.
      entry.observation.receivingObserved = true;
      entry.observation.idleProven = false;
      entry.observation.retiring = false;
      entry.observation.retired = false;
      void sample().then(() => sample());
    },
    retire(track) {
      const entry = receivers.get(track);
      if (!entry || entry.observation.retired) return;
      entry.observation.idleProven = false;
      entry.observation.retiring = true;
      void sample().then(() => sample());
    },
  };
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args, newTarget) {
      const connection = Reflect.construct(target, args, newTarget) as RTCPeerConnection;
      connections.add(connection);
      const addTransceiver = connection.addTransceiver.bind(connection);
      connection.addTransceiver = (trackOrKind, init) => {
        const transceiver = addTransceiver(trackOrKind, init);
        if (typeof trackOrKind === 'string' && init?.direction === 'recvonly') {
          offeredPlaceholders.add(transceiver.receiver);
        }
        return transceiver;
      };
      connection.addEventListener('track', ({ receiver, track, streams }) => {
        // An offered receive slot can acquire stream metadata before it carries RTP.
        const hasStream = streams.length > 0 && !offeredPlaceholders.has(receiver);
        const existing = receivers.get(track);
        if (existing) {
          if (hasStream) {
            existing.observation.receivingObserved = true;
            existing.observation.idleProven = false;
          }
          return;
        }
        const id = String(receivers.size);
        const initial = ledger.read(id);
        const observation = {
          track, id, retiring: false, retired: false, finalMissing: false, last: initial, history: { ...initial },
          idleProven: false, receivingObserved: hasStream || !track.muted,
        };
        receivers.set(track, { connection, receiver, observation });
        void sample().then(() => sample());
        track.addEventListener('unmute', () => {
          observation.receivingObserved = true;
          observation.idleProven = false;
          void sample().then(() => sample());
        });
        track.addEventListener('ended', () => window.fixtureInbound.retire(track), { once: true });
      });
      return connection;
    },
  });
  window.setInterval(() => { void sample(); }, 40);
}

// Interrupts just the open signaling socket, without inspecting its URL or messages.
export function setupFixtureSignalInterruption() {
  let socket: WebSocket | undefined;
  window.WebSocket = new Proxy(window.WebSocket, {
    construct(target, args, newTarget) {
      socket = Reflect.construct(target, args, newTarget) as WebSocket;
      return socket;
    },
  });
  window.interruptFixtureSignal = () => {
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error('SDK signaling is not connected');
    socket.close(4000, 'local fixture interruption');
  };
}

interface ReceiverCoverage {
  trackId: string;
  retired: boolean;
  idleProven: boolean;
}

export function unresolvedReceiverIds(receivers: ReceiverCoverage[], attributed: ReadonlySet<string>,
  inboundTrackIds: string[]) {
  const reported = new Set(inboundTrackIds);
  const unresolved = new Set(inboundTrackIds.filter((id) => !attributed.has(id)));
  for (const { trackId, retired, idleProven } of receivers) {
    if (attributed.has(trackId) && reported.has(trackId)) continue;
    if (!retired && idleProven && !attributed.has(trackId) && !reported.has(trackId)) continue;
    unresolved.add(trackId);
  }
  return [...unresolved];
}
