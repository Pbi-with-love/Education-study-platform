import type { ErrorCode, RoomPreviewResponse, SystemRole } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';

export function refusalText(code: ErrorCode): string {
  return errorText(
    { code },
    { ROOM_FULL: 'This room is full. You can still watch silently.' },
  );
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
