export type MediaSource = 'microphone' | 'camera' | 'screen_share';

export interface MediaParticipant {
  sid: string;
  identity: string;
  tracks: { sid: string; source: MediaSource | null }[];
}

export interface MediaTarget {
  room: string;
  kind: 'main' | 'screen';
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
  listParticipants(room: string): Promise<MediaParticipant[]>;
  removeParticipant(room: string, identity: string): Promise<void>;
  deleteRoom(room: string): Promise<void>;
}
