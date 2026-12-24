import { defaultAvatarUrl } from '../identity/index.ts';
import type { RoomPhase } from '@nexus/contracts';

export function canChat({ phase, onBreak }: { phase: RoomPhase | null; onBreak: boolean }) {
  return phase === 'PROBLEM' && !onBreak ? 'CHAT_LOCKED' : null;
}

export function canVote(isAsker: boolean) {
  return isAsker ? 'OWN_QUESTION' : null;
}

export function canAccept({ isAsker, isController }: { isAsker: boolean; isController: boolean }) {
  return isAsker || isController ? null : 'NOT_ASKER';
}

export function canDelete({ isAuthor, isHost, isModerator }: {
  isAuthor: boolean; isHost: boolean; isModerator: boolean;
}) {
  return isAuthor || isHost || isModerator;
}
// Names the sender of a message; without an id the account was deleted.
export function senderOf(userId: string | null,
  profile?: { displayName: string | null; username: string; avatarUrl?: string | null }) {
  return {
    name: profile?.displayName || profile?.username || 'Deleted user',
    avatarUrl: userId ? profile?.avatarUrl || defaultAvatarUrl(userId) : null,
  };
}
