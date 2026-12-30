import {
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
  type Participant,
  type RemoteParticipant,
  type RemoteTrackPublication,
  type RoomConnectOptions,
} from 'livekit-client';
import type { LocalMediaTrackLike } from './localDevices';

export type LiveKitConnectionKind = 'av' | 'screen';

export type LiveKitTrackSource = 'microphone' | 'camera' | 'screen_share';

export interface MediaRemoteTrackPublication {
  readonly trackSid: string;
  readonly participantIdentity: string;
  readonly kind: 'audio' | 'video';
  readonly source: LiveKitTrackSource | 'unknown';
  readonly isSubscribed: boolean;
  readonly mediaStreamTrack?: MediaStreamTrack | null;
}

export interface MediaLocalPermissions {
  readonly canSubscribe: boolean;
  readonly canPublish: boolean;
}

export interface MediaRoomEventMap {
  connected: () => void;
  reconnecting: () => void;
  reconnected: () => void;
  disconnected: (reason?: string) => void;
  participantPermissionsChanged: (permissions: MediaLocalPermissions) => void;
  trackPublished: (publication: MediaRemoteTrackPublication) => void;
  trackUnpublished: (publication: MediaRemoteTrackPublication) => void;
  trackSubscribed: (publication: MediaRemoteTrackPublication) => void;
  trackUnsubscribed: (publication: MediaRemoteTrackPublication) => void;
  audioPlaybackStatusChanged: (canPlayback: boolean) => void;
  localTrackUnpublished: (source: LiveKitTrackSource) => void;
}

export interface MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  readonly canPlaybackAudio: boolean;
  readonly permissions: MediaLocalPermissions;
  connect(url: string, token: string, options: { autoSubscribe: false }): Promise<void>;
  disconnect(): Promise<void>;
  publishTrack(track: LocalMediaTrackLike, source: LiveKitTrackSource): Promise<void>;
  unpublishTrack(source: LiveKitTrackSource, track?: LocalMediaTrackLike): Promise<void>;
  unpublishAllLocalTracks(): Promise<void>;
  setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void;
  getRemotePublications?(): readonly MediaRemoteTrackPublication[];
  startAudio(): Promise<void>;
  stopRetries(): void;
  on<K extends keyof MediaRoomEventMap>(event: K, listener: MediaRoomEventMap[K]): () => void;
  dispose(): void;
}

export interface MediaReconnectPolicyOptions {
  readonly maxRetryDurationMs?: number;
  readonly shouldRetry?: () => boolean;
}

export function createBoundedReconnectPolicy(options: MediaReconnectPolicyOptions = {}) {
  const maxRetryDurationMs = options.maxRetryDurationMs ?? 30_000;
  const shouldRetry = options.shouldRetry;

  return {
    nextRetryDelayInMs(context: { retryCount: number; elapsedMs: number }): number | null {
      if (shouldRetry && !shouldRetry()) return null;
      if (context.elapsedMs >= maxRetryDurationMs) return null;
      const remainingMs = maxRetryDurationMs - context.elapsedMs;
      const baseDelayMs = Math.min(300 * 2 ** context.retryCount, 5_000);
      return Math.max(1, Math.min(baseDelayMs, remainingMs));
    },
  };
}

function mapTrackSource(source: Track.Source): LiveKitTrackSource | 'unknown' {
  switch (source) {
    case Track.Source.Microphone:
      return 'microphone';
    case Track.Source.Camera:
      return 'camera';
    case Track.Source.ScreenShare:
      return 'screen_share';
    default:
      return 'unknown';
  }
}

function toSdkTrackSource(source: LiveKitTrackSource): Track.Source {
  switch (source) {
    case 'microphone':
      return Track.Source.Microphone;
    case 'camera':
      return Track.Source.Camera;
    case 'screen_share':
      return Track.Source.ScreenShare;
  }
}

function mapRemotePublication(
  publication: RemoteTrackPublication,
  participant: RemoteParticipant,
  track?: unknown,
): MediaRemoteTrackPublication {
  const mediaStreamTrack = publication.isSubscribed
    ? ((track as { mediaStreamTrack?: MediaStreamTrack } | null)?.mediaStreamTrack ??
      publication.track?.mediaStreamTrack ??
      null)
    : null;
  return {
    trackSid: publication.trackSid,
    participantIdentity: participant.identity,
    kind: publication.kind === Track.Kind.Audio ? 'audio' : 'video',
    source: mapTrackSource(publication.source),
    isSubscribed: publication.isSubscribed,
    mediaStreamTrack,
  };
}

export function createLiveKitRoomAdapter(
  kind: LiveKitConnectionKind,
  options: MediaReconnectPolicyOptions = {},
): MediaRoomConnection {
  let retriesStopped = false;
  let disposed = false;

  const listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  const publishedTracks = new Map<LiveKitTrackSource, LocalMediaTrackLike>();

  const room = new Room({
    stopLocalTrackOnUnpublish: true,
    reconnectPolicy: createBoundedReconnectPolicy({
      maxRetryDurationMs: options.maxRetryDurationMs,
      shouldRetry: () => !retriesStopped && !disposed && (options.shouldRetry?.() ?? true),
    }),
  });

  function emit<K extends keyof MediaRoomEventMap>(
    event: K,
    ...args: Parameters<MediaRoomEventMap[K]>
  ): void {
    const set = listeners.get(event);
    if (!set) return;
    for (const listener of [...set]) {
      listener(...args);
    }
  }

  const onConnected = () => emit('connected');
  const onReconnecting = () => emit('reconnecting');
  const onReconnected = () => emit('reconnected');
  const onDisconnected = (reason?: unknown) => {
    emit('disconnected', reason === undefined ? undefined : String(reason));
  };
  const onPermissionsChanged = (
    _prev: unknown,
    participant: Participant,
  ) => {
    if (participant !== room.localParticipant) return;
    emit('participantPermissionsChanged', {
      canSubscribe: Boolean(participant.permissions?.canSubscribe),
      canPublish: Boolean(participant.permissions?.canPublish),
    });
  };
  const onTrackPublished = (pub: RemoteTrackPublication, participant: RemoteParticipant) => {
    emit('trackPublished', mapRemotePublication(pub, participant));
  };
  const onTrackUnpublished = (pub: RemoteTrackPublication, participant: RemoteParticipant) => {
    emit('trackUnpublished', mapRemotePublication(pub, participant));
  };
  const onTrackSubscribed = (track: unknown, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
    emit('trackSubscribed', mapRemotePublication(pub, participant, track));
  };
  const onTrackUnsubscribed = (_track: unknown, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
    emit('trackUnsubscribed', mapRemotePublication(pub, participant));
  };
  const onAudioPlaybackStatusChanged = () => {
    emit('audioPlaybackStatusChanged', room.canPlaybackAudio);
  };
  const onLocalTrackUnpublished = (pub: LocalTrackPublication) => {
    const mapped = mapTrackSource(pub.source);
    if (mapped !== 'unknown') {
      const current = publishedTracks.get(mapped);
      const pubTrack = pub.track?.mediaStreamTrack;
      if (current && (!pubTrack || current === (pubTrack as unknown as LocalMediaTrackLike))) {
        publishedTracks.delete(mapped);
      }
      emit('localTrackUnpublished', mapped);
    }
  };

  room.on(RoomEvent.Connected, onConnected);
  room.on(RoomEvent.Reconnecting, onReconnecting);
  room.on(RoomEvent.SignalReconnecting, onReconnecting);
  room.on(RoomEvent.Reconnected, onReconnected);
  room.on(RoomEvent.Disconnected, onDisconnected);
  room.on(RoomEvent.ParticipantPermissionsChanged, onPermissionsChanged);
  room.on(RoomEvent.TrackPublished, onTrackPublished);
  room.on(RoomEvent.TrackUnpublished, onTrackUnpublished);
  room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
  room.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
  room.on(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackStatusChanged);
  room.on(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished);

  return {
    kind,

    get canPlaybackAudio(): boolean {
      return room.canPlaybackAudio;
    },

    get permissions(): MediaLocalPermissions {
      return {
        canSubscribe: Boolean(room.localParticipant.permissions?.canSubscribe),
        canPublish: Boolean(room.localParticipant.permissions?.canPublish),
      };
    },

    async connect(url: string, token: string, connectOptions: { autoSubscribe: false }): Promise<void> {
      const sdkOptions: RoomConnectOptions = { autoSubscribe: connectOptions.autoSubscribe };
      await room.connect(url, token, sdkOptions);
    },

    async disconnect(): Promise<void> {
      publishedTracks.clear();
      await room.disconnect(true);
    },

    async publishTrack(track: LocalMediaTrackLike, source: LiveKitTrackSource): Promise<void> {
      publishedTracks.set(source, track);
      await room.localParticipant.publishTrack(track as unknown as MediaStreamTrack, {
        source: toSdkTrackSource(source),
      });
    },

    async unpublishTrack(source: LiveKitTrackSource, track?: LocalMediaTrackLike): Promise<void> {
      if (track !== undefined) {
        if (publishedTracks.get(source) === track) {
          publishedTracks.delete(source);
        }
        await room.localParticipant.unpublishTrack(track as unknown as MediaStreamTrack, true);
        return;
      }
      const currentTrack = publishedTracks.get(source);
      publishedTracks.delete(source);
      if (currentTrack) {
        await room.localParticipant.unpublishTrack(currentTrack as unknown as MediaStreamTrack, true);
      }
    },

    async unpublishAllLocalTracks(): Promise<void> {
      const tracks = [...publishedTracks.values()];
      publishedTracks.clear();
      if (tracks.length > 0) {
        await room.localParticipant.unpublishTracks(tracks as unknown as MediaStreamTrack[]);
      }
    },

    setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void {
      const participant = room.remoteParticipants.get(participantIdentity);
      const pub = participant?.trackPublications.get(trackSid);
      if (pub) {
        pub.setSubscribed(subscribed);
      }
    },

    getRemotePublications(): readonly MediaRemoteTrackPublication[] {
      const result: MediaRemoteTrackPublication[] = [];
      for (const participant of room.remoteParticipants.values()) {
        for (const pub of participant.trackPublications.values()) {
          result.push(mapRemotePublication(pub, participant));
        }
      }
      return result;
    },

    async startAudio(): Promise<void> {
      await room.startAudio();
    },

    stopRetries(): void {
      retriesStopped = true;
    },

    on<K extends keyof MediaRoomEventMap>(event: K, listener: MediaRoomEventMap[K]): () => void {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener as (...args: unknown[]) => void);
      return () => {
        set?.delete(listener as (...args: unknown[]) => void);
      };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      retriesStopped = true;
      publishedTracks.clear();
      listeners.clear();
      room.off(RoomEvent.Connected, onConnected);
      room.off(RoomEvent.Reconnecting, onReconnecting);
      room.off(RoomEvent.SignalReconnecting, onReconnecting);
      room.off(RoomEvent.Reconnected, onReconnected);
      room.off(RoomEvent.Disconnected, onDisconnected);
      room.off(RoomEvent.ParticipantPermissionsChanged, onPermissionsChanged);
      room.off(RoomEvent.TrackPublished, onTrackPublished);
      room.off(RoomEvent.TrackUnpublished, onTrackUnpublished);
      room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
      room.off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
      room.off(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackStatusChanged);
      room.off(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished);
      void room.disconnect(true);
    },
  };
}
