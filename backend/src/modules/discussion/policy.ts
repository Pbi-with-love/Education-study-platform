import type { RoomPhase } from '@nexus/contracts';

export function canChat(phase: RoomPhase) {
  return phase === 'PROBLEM' ? 'CHAT_LOCKED' : null;
}

export function canVote(isAsker: boolean) {
  return isAsker ? 'OWN_QUESTION' : null;
}

export function canAccept({ isAsker, isController }: { isAsker: boolean; isController: boolean }) {
  return isAsker || isController ? null : 'NOT_ASKER';
}
