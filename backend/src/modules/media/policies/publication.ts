import type { MediaSource } from '@nexus/contracts';
import type { MediaKind } from './access.ts';

export interface PublicationObservation {
  tracks: { sid: string; source: MediaSource | null }[];
  permissions?: { canSubscribe: boolean; canPublish: boolean; canPublishData: boolean; sources: (MediaSource | null)[] };
}

export function sourceKind(source: MediaSource): MediaKind {
  return source === 'screen_share' ? 'screen' : 'main';
}

export function sourcesMatch(participant: PublicationObservation, allowed: readonly MediaSource[]) {
  const permissions = participant.permissions;
  return !permissions || (permissions.canSubscribe && !permissions.canPublishData &&
    permissions.canPublish === (allowed.length > 0) && permissions.sources.length === allowed.length &&
    allowed.every(source => permissions.sources.includes(source)));
}

export function verifiedTracks(participant: PublicationObservation, allowed: readonly MediaSource[]) {
  const found = new Set<MediaSource>();
  for (const { source } of participant.tracks) {
    if (!source || !allowed.includes(source) || found.has(source)) return;
    found.add(source);
  }
  return found;
}
