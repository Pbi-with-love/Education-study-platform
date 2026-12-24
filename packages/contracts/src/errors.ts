export type ErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_IN_ROOM'
  | 'NOT_A_MEMBER'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_CLOSED'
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
