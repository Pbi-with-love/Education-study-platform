import type {
  LiveKitConnectionKind,
  MediaLocalPermissions,
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';

export function createFakeLiveKitAdapter(kind: LiveKitConnectionKind): MediaRoomConnection {
  const listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  let canPlaybackAudio = true;
  const permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: true };

  function emit<K extends keyof MediaRoomEventMap>(
    event: K,
    ...args: Parameters<MediaRoomEventMap[K]>
  ): void {
    for (const listener of [...(listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  return {
    kind,
    get canPlaybackAudio() {
      return canPlaybackAudio;
    },
    get permissions() {
      return permissions;
    },
    async connect() {
      emit('connected');
    },
    async disconnect() {},
    async publishTrack() {},
    async unpublishTrack() {},
    async unpublishAllLocalTracks() {},
    setSubscribed() {},
    getRemotePublications(): readonly MediaRemoteTrackPublication[] {
      return [];
    },
    async startAudio() {
      canPlaybackAudio = true;
      emit('audioPlaybackStatusChanged', true);
    },
    stopRetries() {},
    on(event, listener) {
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
    dispose() {
      listeners.clear();
    },
  };
}
