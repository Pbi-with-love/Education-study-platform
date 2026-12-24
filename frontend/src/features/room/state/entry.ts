import type { ErrorCode, LiveParticipant } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';

export const CAMERA_LIMIT_TEXT =
  '4 cameras are already on. Try again when someone turns theirs off.';

export function refusalText(code: ErrorCode): string {
  return errorText(
    { code },
    { ROOM_FULL: 'This room is full. You can still watch silently.' },
  );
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
