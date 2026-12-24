import type { ErrorCode, LiveParticipant } from '@nexus/contracts';

// Stub for spec 028; the tests in tests/room/rhythm.test.ts describe it.
export function refusalText(code: ErrorCode): string {
  const text: Partial<Record<ErrorCode, string>> = {
    ROOM_FULL: 'This room is full. You can still watch silently.',
    ROOM_CLOSED: 'This room is closed.',
    BANNED: 'You are banned from this room.',
    INVITE_REQUIRED: 'This room is private. You need an invite link.',
    INVITE_INVALID: 'This invite link no longer works.',
    ROOM_NOT_FOUND: 'We could not find this room.',
  };
  return text[code] ?? '';
}

export function canTurnCameraOn(participants: LiveParticipant[], myUserId: string): boolean {
  const camerasOn = participants.filter(
    (participant) =>
      participant.userId !== myUserId &&
      participant.connected &&
      participant.isCameraOn,
  ).length;
  return camerasOn < 4;
}
