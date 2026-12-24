export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'USER_NOT_FOUND'
  | 'EMAIL_TAKEN'
  | 'USERNAME_TAKEN'
  | 'GOAL_NOT_FOUND'
  | 'QUESTION_NOT_FOUND'
  | 'OWN_QUESTION'
  | 'NOT_ASKER'
  | 'NOT_CONTROLLER'
  | 'NOT_YOUR_MESSAGE'
  | 'NOT_YOUR_QUESTION'
  | 'INVALID_INPUT'
  | 'NOT_IN_ROOM'
  | 'NOT_A_MEMBER'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_CLOSED'
  | 'BANNED'
  | 'INVITE_REQUIRED'
  | 'ROOM_FULL'
  | 'READ_ONLY'
  | 'NOT_HOST'
  | 'CHAT_LOCKED'
  | 'MESSAGE_NOT_FOUND'
  | 'PEER_NOT_FOUND'
  | 'INVALID_STATE'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export type AckResult<T = unknown> =
  | { ok: true; data?: T }
  | { ok: false; code: ErrorCode; message: string };
