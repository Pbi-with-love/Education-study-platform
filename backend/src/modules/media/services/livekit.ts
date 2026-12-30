import { AccessToken, RoomServiceClient, TrackSource, TrackType } from 'livekit-server-sdk';
import { MediaProviderError } from './provider.ts';
import type { MediaProvider, MediaSource, MediaTarget } from './provider.ts';

interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

type Management = Pick<RoomServiceClient,
  'createRoom' | 'updateParticipant' | 'listParticipants' | 'removeParticipant' | 'deleteRoom'> &
  Partial<Pick<RoomServiceClient, 'listRooms'>>;

const liveKitSources = {
  microphone: TrackSource.MICROPHONE,
  camera: TrackSource.CAMERA,
  screen_share: TrackSource.SCREEN_SHARE,
} satisfies Record<MediaSource, TrackSource>;

function fromLiveKitSource(source: TrackSource): MediaSource | null {
  for (const name of Object.keys(liveKitSources) as MediaSource[]) {
    if (liveKitSources[name] === source) return name;
  }
  return null;
}

function validateConfig(config: LiveKitConfig, client: Management) {
  if (!client || typeof config?.apiKey !== 'string' || !config.apiKey.trim()
    || typeof config.apiSecret !== 'string' || !config.apiSecret.trim()
    || typeof config.url !== 'string' || !URL.canParse(config.url)) {
    throw new MediaProviderError('INVALID_INPUT');
  }
  const url = new URL(config.url);
  if (!['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol)
    || url.username || url.password || url.search || url.hash) {
    throw new MediaProviderError('INVALID_INPUT');
  }
}

function validateIdentifiers(...identifiers: string[]) {
  if (identifiers.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id))) {
    throw new MediaProviderError('INVALID_INPUT');
  }
}

function validateTarget(target: MediaTarget) {
  validateIdentifiers(target?.room, target?.identity);
  if ((target.kind !== 'main' && target.kind !== 'screen')
    || (target.role !== 'seated' && target.role !== 'watch')
    || (target.kind === 'screen' && target.role === 'watch')) {
    throw new MediaProviderError('INVALID_INPUT');
  }
}

function publishSources(target: MediaTarget, sources: readonly MediaSource[]): TrackSource[] {
  const allowed: readonly MediaSource[] = target.role === 'watch' ? []
    : target.kind === 'main' ? ['microphone', 'camera'] : ['screen_share'];
  if (!Array.isArray(sources)) throw new MediaProviderError('INVALID_INPUT');
  const requested = [...new Set<MediaSource>(sources)];
  if (requested.some((source) => !allowed.includes(source))) throw new MediaProviderError('INVALID_INPUT');
  return requested.map((source) => liveKitSources[source]);
}

async function liveKitCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new MediaProviderError('MEDIA_UNAVAILABLE');
  }
}

export function createLiveKitProvider(config: LiveKitConfig, client: Management): MediaProvider {
  validateConfig(config, client);
  const { url, apiKey, apiSecret } = config;

  return {
    async createRoom(room) {
      validateIdentifiers(room);
      await liveKitCall(() => client.createRoom({ name: room }));
    },

    async issueJoinCredential(target) {
      validateTarget(target);
      return liveKitCall(async () => {
        const deadline = Math.floor(Date.now() / 1000) + 60;
        const credential = new AccessToken(apiKey, apiSecret, { identity: target.identity });
        // The SDK signer takes a numeric ttl field as an absolute Unix deadline.
        credential.ttl = deadline;
        credential.addGrant({
          room: target.room,
          roomJoin: true,
          hidden: target.role === 'watch',
          canSubscribe: false,
          canPublish: false,
          canPublishData: false,
          canUpdateOwnMetadata: false,
          canSubscribeMetrics: false,
          roomCreate: false,
          roomList: false,
          roomRecord: false,
          roomAdmin: false,
          ingressAdmin: false,
          recorder: false,
        });
        return { url, token: await credential.toJwt(), expiresAt: new Date(deadline * 1000).toISOString() };
      });
    },

    async setPermissions(target, { canSubscribe, sources }) {
      validateTarget(target);
      if (typeof canSubscribe !== 'boolean') throw new MediaProviderError('INVALID_INPUT');
      const canPublishSources = publishSources(target, sources);
      await liveKitCall(() => client.updateParticipant(target.room, target.identity, {
        permission: {
          canSubscribe,
          canPublish: canPublishSources.length > 0,
          canPublishSources,
          canPublishData: false,
          canUpdateMetadata: false,
          canSubscribeMetrics: false,
          hidden: target.role === 'watch',
          recorder: false,
        },
      }));
    },

    async roomExists(room) {
      validateIdentifiers(room);
      const listRooms = client.listRooms?.bind(client);
      if (!listRooms) throw new MediaProviderError('MEDIA_UNAVAILABLE');
      return (await liveKitCall(() => listRooms([room]))).some(candidate => candidate.name === room);
    },

    async listParticipants(room) {
      validateIdentifiers(room);
      return liveKitCall(async () => (await client.listParticipants(room)).map(({ sid, identity, tracks, permission }) => ({
        sid, identity, tracks: tracks.map((track) => {
          const source = fromLiveKitSource(track.source);
          const expected = source === 'microphone' ? TrackType.AUDIO : TrackType.VIDEO;
          return { sid: track.sid, source: track.type === expected ? source : null };
        }),
        permissions: {
          canSubscribe: permission?.canSubscribe === true,
          canPublish: permission?.canPublish === true,
          canPublishData: permission?.canPublishData === true,
          sources: permission?.canPublishSources.map(fromLiveKitSource) ?? [],
        },
      })));
    },

    async removeParticipant(room, identity) {
      validateIdentifiers(room, identity);
      await liveKitCall(() => client.removeParticipant(room, identity));
    },

    async deleteRoom(room) {
      validateIdentifiers(room);
      await liveKitCall(() => client.deleteRoom(room));
    },
  };
}

export function createConfiguredLiveKitProvider(config?: LiveKitConfig & { roomAutoCreate?: string }) {
  if (!config) return undefined;
  if (config.roomAutoCreate !== 'false' || !URL.canParse(config.url))
    throw new MediaProviderError('INVALID_INPUT');
  const managementUrl = new URL(config.url);
  if (managementUrl.protocol === 'ws:') managementUrl.protocol = 'http:';
  if (managementUrl.protocol === 'wss:') managementUrl.protocol = 'https:';
  return createLiveKitProvider(config, new RoomServiceClient(managementUrl.href, config.apiKey, config.apiSecret,
    { requestTimeout: 2, failover: false }));
}
