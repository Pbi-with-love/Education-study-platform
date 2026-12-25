import type { ErrorCode, LiveParticipant, RoomPreviewResponse, SystemRole } from '@nexus/contracts';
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

/** The refusals only an admin's logged entry can lift. */
export const NEEDS_PASS: ReadonlySet<string | null | undefined> = new Set<ErrorCode>([
  'BANNED',
  'INVITE_REQUIRED',
  'INVITE_INVALID',
]);

/** Watching that only an admin pass allows: watching is allowed, joining is refused for a pass reason. */
export function isLoggedVisit(role: SystemRole | undefined, data: RoomPreviewResponse | undefined): boolean {
  return role === 'admin' && !!data?.silent.allowed && NEEDS_PASS.has(data.join.code);
}

export function mayAskForEntry(role: SystemRole | undefined, data: RoomPreviewResponse | undefined): boolean {
  return role === 'admin' && !!data && !data.silent.allowed && NEEDS_PASS.has(data.silent.code);
}
