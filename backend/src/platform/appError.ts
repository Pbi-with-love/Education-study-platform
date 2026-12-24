import type { ErrorCode } from '@nexus/contracts';

const messages: Record<ErrorCode, string> = {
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
  RATE_LIMITED: 'Too many requests. Try again later.',
  INTERNAL: 'Something went wrong.',
};

export class AppError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message = messages[code]) {
    super(message);
    this.code = code;
  }
}
