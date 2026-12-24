import type { RoomPhase } from '@nexus/contracts';

export function canChat(phase: RoomPhase) {
  return phase === 'PROBLEM' ? 'CHAT_LOCKED' : null;
}
