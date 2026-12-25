export type ErrorTexts = Readonly<Record<string, string | undefined>>;

const GENERAL: ErrorTexts = {
  BANNED: 'You are banned from this room.',
  INVITE_REQUIRED: 'This room is private. You need an invite link.',
  INVITE_INVALID: 'This invite link no longer works. Ask the host for a new one.',
  ROOM_FULL: 'This room is full right now.',
  ROOM_CLOSED: 'This room is closed.',
  ROOM_NOT_FOUND: 'We could not find this room.',
  NOT_HOST: 'Only the host can do this.',
  NOT_MODERATOR: 'Only the host and moderators can do this.',
  NOT_CONTROLLER: 'Someone else controls the room right now.',
  NOT_ADMIN: 'Only admins can do this.',
  REPORT_NOT_FOUND: 'This report is no longer there.',
  REPORT_HANDLED: 'Another admin has already handled this report.',
  SUSPENDED: 'This account is suspended.',
  INVALID_TARGET: 'You cannot do this to the host or to yourself.',
  MEMBER_NOT_FOUND: 'This person is no longer in the room.',
  INVITE_NOT_FOUND: 'This invite link does not exist any more.',
  NOT_A_MEMBER: 'You are not in this room any more. Join it again.',
  NOT_IN_ROOM: 'You are not in this room any more. Join it again.',
  READ_ONLY: 'You are only watching. Join the room to take part.',
  CHAT_LOCKED: 'Chat is closed in the Problem phase. It opens in the next phase or in a break.',
  NOT_YOUR_MESSAGE: 'You cannot delete this.',
  NOT_YOUR_QUESTION: 'You cannot delete this.',
  RATE_LIMITED: 'Too many tries. Wait a moment and try again.',
  UNAUTHENTICATED: 'Please log in again.',
  WRONG_PASSWORD: 'The password is not correct.',
  LAST_ADMIN: 'You are the only admin. Make someone else an admin first.',
  GROUP_NOT_FOUND: 'This group does not exist, or you are not in it.',
  NOT_OWNER: 'Only the owner can do this.',
  GROUP_FULL: 'This group is full (12 people).',
  ALREADY_MEMBER: 'This person is already in the group.',
  OWNER_MUST_HAND_OVER: 'Choose a new owner first.',
  NOTE_NOT_FOUND: 'This note is no longer there.',
  QUESTION_NOT_FOUND: 'We could not find this question.',
  ANSWER_NOT_FOUND: 'This answer is no longer there.',
  ALREADY_ANSWERED: 'You cannot add another answer to this question.',
  NOT_YOUR_ANSWER: 'You cannot delete this.',
  CANNOT_FOLLOW: "You can't follow this person right now.",
  FOLLOW_LIMIT: 'You follow 500 people, the most possible. Unfollow someone first.',
  USER_NOT_FOUND: 'We could not find this person.',
  INTERNAL: 'Something went wrong on our side. Please try again.',
};

export function errorText(error: unknown, overrides: ErrorTexts = {}): string {
  const record =
    typeof error === 'object' && error !== null
      ? (error as Record<string, unknown>)
      : null;

  const code =
    record && Object.hasOwn(record, 'code') && typeof record.code === 'string'
      ? record.code
      : undefined;
  const status =
    record && Object.hasOwn(record, 'status') && typeof record.status === 'number'
      ? record.status
      : undefined;
  const message =
    record && Object.hasOwn(record, 'message') && typeof record.message === 'string'
      ? record.message
      : undefined;
  const requestId =
    record && Object.hasOwn(record, 'requestId') && typeof record.requestId === 'string' && record.requestId
      ? record.requestId
      : undefined;

  const withRequestId = (text: string) =>
    code === 'INTERNAL' && requestId ? `${text} Error code: ${requestId}` : text;

  if (code) {
    if (Object.hasOwn(overrides, code)) {
      const override = overrides[code];
      if (override) return withRequestId(override);
    }

    if (Object.hasOwn(GENERAL, code)) {
      const general = GENERAL[code];
      if (general) return withRequestId(general);
    }
  }

  if (message && (code || typeof status === 'number')) {
    return message;
  }

  return 'Something went wrong. Please try again.';
}
