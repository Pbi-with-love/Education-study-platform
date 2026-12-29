import type { RoomServiceClient } from 'livekit-server-sdk';
import type { MediaProvider } from './provider.ts';

interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

type Management = Pick<RoomServiceClient,
  'createRoom' | 'updateParticipant' | 'listParticipants' | 'removeParticipant' | 'deleteRoom'>;

export function createLiveKitProvider(_config: LiveKitConfig, _client: Management): MediaProvider {
  throw new Error('LiveKit provider is missing');
}
