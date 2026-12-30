import type { MediaSource } from '@nexus/contracts';
import type { MediaKind } from '../policies/access.ts';
import type { PublicationObservation } from '../policies/publication.ts';

export type { MediaSource };

export interface MediaParticipant extends PublicationObservation {
  sid: string;
  identity: string;
}

export interface MediaTarget {
  room: string;
  kind: MediaKind;
  identity: string;
  role: 'seated' | 'watch';
}

export interface MediaProvider {
  createRoom(room: string): Promise<void>;
  issueJoinCredential(target: MediaTarget): Promise<{ url: string; token: string; expiresAt: string }>;
  setPermissions(target: MediaTarget, permissions: {
    canSubscribe: boolean;
    sources: readonly MediaSource[];
  }): Promise<void>;
  roomExists(room: string): Promise<boolean>;
  listParticipants(room: string): Promise<MediaParticipant[]>;
  removeParticipant(room: string, identity: string): Promise<void>;
  deleteRoom(room: string): Promise<void>;
}

export class MediaProviderError extends Error {
  readonly code: 'INVALID_INPUT' | 'MEDIA_UNAVAILABLE';

  constructor(code: MediaProviderError['code']) {
    super(code === 'INVALID_INPUT' ? 'Invalid media provider input.' : 'Media provider unavailable.');
    this.name = 'MediaProviderError';
    this.code = code;
  }
}
