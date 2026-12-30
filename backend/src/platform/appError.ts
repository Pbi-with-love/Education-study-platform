import type { ErrorCode } from '@nexus/contracts';

const messages: Partial<Record<ErrorCode, string>> = {
  SUSPENDED: 'This account is suspended.',
  NOT_ADMIN: 'Only admins can do this.',
  LAST_ADMIN: 'Make someone else an admin first.',
  REPORT_HANDLED: 'This report has already been handled.',
  REPORT_NOT_FOUND: 'Report not found.',
  UNAUTHENTICATED: 'Invalid or expired access token.',
  INVALID_CREDENTIALS: 'Invalid credentials.',
  WRONG_PASSWORD: 'The password is not correct.',
  USER_NOT_FOUND: 'User not found.',
  EMAIL_TAKEN: 'Email is already registered.',
  USERNAME_TAKEN: 'Username is already taken.',
  INVALID_INPUT: 'Invalid input.',
  NOT_IN_ROOM: 'You are not in this room.',
  NOT_A_MEMBER: 'You are not a member of this room.',
  ROOM_NOT_FOUND: 'Room not found.',
  ROOM_CLOSED: 'This room is closed.',
  READ_ONLY: 'This room is read-only for lurkers.',
  NOT_HOST: 'Only the host can do this.',
  CHAT_LOCKED: 'Chat is locked during the problem phase.',
  MESSAGE_NOT_FOUND: 'Message not found.',
  PEER_NOT_FOUND: 'Peer not found.',
  INVALID_STATE: 'The timer cannot do that right now.',
  MEDIA_IN_USE: 'This account has a call in another tab.',
  MEDIA_UNAVAILABLE: 'Media is unavailable. Try again later.',
  RATE_LIMITED: 'Too many requests. Try again later.',
  INTERNAL: 'Something went wrong.',
};

const statuses: Partial<Record<ErrorCode, number>> = {
  SUSPENDED: 403,
  NOT_ADMIN: 403,
  LAST_ADMIN: 409,
  REPORT_HANDLED: 409,
  REPORT_NOT_FOUND: 404,
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  NOT_HOST: 403,
  WRONG_PASSWORD: 403,
  USER_NOT_FOUND: 404,
  ROOM_NOT_FOUND: 404,
  ROOM_CLOSED: 409,
  EMAIL_TAKEN: 409,
  USERNAME_TAKEN: 409,
  RATE_LIMITED: 429,
  MEDIA_IN_USE: 409,
  MEDIA_UNAVAILABLE: 503,
};

export class AppError extends Error {
  readonly until?: string | null;
  readonly code: ErrorCode;
  readonly status: number;
  constructor(code: ErrorCode, message = messages[code] ?? code, status = statuses[code] ?? 500, until?: string | null) {
    super(message);
    this.until = until;
    this.status = status;
    this.code = code;
  }
}
