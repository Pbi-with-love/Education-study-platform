import type { ErrorCode, LiveParticipant } from '@nexus/contracts';

export const CAMERA_LIMIT_TEXT =
  '4 cameras are already on. Try again when someone turns theirs off.';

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

// shortcut: client-side limit, move to the server with LiveKit
export function canTurnCameraOn(participants: LiveParticipant[], myUserId: string): boolean {
  const camerasOn = participants.filter(
    (participant) =>
      participant.userId !== myUserId &&
      participant.connected &&
      participant.isCameraOn,
  ).length;
  return camerasOn < 4;
}
