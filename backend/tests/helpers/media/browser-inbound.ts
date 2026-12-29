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
    };
    fixtureReconnectEvents: string[];
    interruptFixtureSignal: () => void;
  }
}

// Installed before the SDK. It observes native receivers without controlling subscriptions.
export function setupBrowserInbound(createLedger: typeof createInboundLedger) {
  const ledger = createLedger();
  const receivers = new Map<MediaStreamTrack, { receiver: RTCRtpReceiver; observation: ReceiverObservation }>();
  const connections = new Set<RTCPeerConnection>();
  const inboundTrackIds = new Set<string>();
  let unattributedRtp = false;
  let pending: Promise<NativeObservation> | undefined;

  const capture = async (receiver: RTCRtpReceiver, observation: ReceiverObservation) => {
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
    const kind = observation.track.kind === 'audio' ? 'audio' : 'video';
    ledger.sample(observation.id, kind, reports);
    const latest = ledger.read(observation.id);
    for (const metric of ['bytes', 'frames', 'energy'] as const) {
      if (latest[metric] !== null) observation.history[metric] = latest[metric];
    }
    if (observation.track.readyState === 'ended' || observation.retiring) {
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
      Promise.all([...receivers.values()].map(({ receiver, observation }) => capture(receiver, observation))),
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
    resume(track) {
      const entry = receivers.get(track);
      if (!entry) return;
      // The SFU can reuse a negotiated transceiver after unpublish.
      entry.observation.retiring = false;
      entry.observation.retired = false;
      void sample().then(() => sample());
    },
    retire(track) {
      const entry = receivers.get(track);
      if (!entry || entry.observation.retired) return;
      entry.observation.retiring = true;
      void sample().then(() => sample());
    },
  };
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args, newTarget) {
      const connection = Reflect.construct(target, args, newTarget) as RTCPeerConnection;
      connections.add(connection);
      connection.addEventListener('track', ({ receiver, track }) => {
        if (receivers.has(track)) return;
        const id = String(receivers.size);
        const initial = ledger.read(id);
        receivers.set(track, { receiver, observation: {
          track, id, retiring: false, retired: false, finalMissing: false, last: initial, history: { ...initial },
        } });
        void sample().then(() => sample());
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

export function unresolvedReceiverIds(_receivers: ReceiverCoverage[], attributed: ReadonlySet<string>,
  inboundTrackIds: string[]) {
  return inboundTrackIds.filter((id) => !attributed.has(id));
}
