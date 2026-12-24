import type { ErrorCode, LiveParticipant } from '@nexus/contracts';

// Stub for spec 028; the tests in tests/room/rhythm.test.ts describe it.
export function refusalText(_code: ErrorCode): string {
  throw new Error('not implemented');
}

export function canTurnCameraOn(_participants: LiveParticipant[], _myUserId: string): boolean {
  throw new Error('not implemented');
}
