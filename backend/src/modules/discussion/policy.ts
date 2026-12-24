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
