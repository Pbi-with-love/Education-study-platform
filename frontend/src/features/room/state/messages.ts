import { errorText, type ErrorTexts } from '../../../lib/errors';
import { NEEDS_PASS } from './entry';

export const ROOM_MESSAGES = {
  REFRESH_401: 'Your session has ended. Please log in again.',
  HANDSHAKE_REFUSED: 'We could not reconnect you. Join the room again.',
  MEMBER_KICKED: 'You were removed from this room. You can join it again.',
  MEMBER_BANNED: 'You are banned from this room.',
  MEMBER_LEFT_GROUP: 'You are no longer in the group this room belongs to.',
  OFFLINE: 'You are offline. Try again when you are back in the room.',
  RECONNECTING_BANNER: 'Connection lost. Reconnecting...',
  BACK_SAME_SESSION: 'You are back in the room.',
  BACK_NEW_SESSION: 'The last session ended while you were away. You are in a new one.',
  CONNECTED_LIVE: 'You are in the room.',
  LEFT_ROOM: 'You left the room. Pick up another session whenever you are ready.',
  DEFAULT_LOBBY: 'Choose a room from your history or create a fresh session.',
  ACK_TIMEOUT: 'Request timed out. Please try again.',
  ACK_DROPPED: 'Connection lost before the server could respond.',
  UNCONFIRMED_MESSAGE: 'We could not confirm this message.',
  MESSAGE_DELETED: 'This message has been deleted.',
  OLDER_LOAD_FAILED: 'We could not load older messages.',
  CHAT_START: 'This is the start of the chat.',
  MISSED_MESSAGES: 'You missed more messages. Load older messages to see them.',
  GOAL_NOT_FOUND: 'Your goals changed in another tab. Check them and save again.',
  GOAL_INVALID_STATE: 'This session has ended, so its goals can no longer change.',
  QUESTION_RATE_LIMITED: 'You are asking a lot at once. Wait a minute and try again.',
  QUESTION_NOT_FOUND: 'This question is no longer available.',
  OWN_QUESTION: 'You cannot vote on your own question.',
  NOT_ASKER: 'Only the person who asked or whoever controls the room can accept an answer.',
  MESSAGE_NOT_FOUND: 'That answer could not be found in this room.',
} as const;

const GOAL_REFUSAL_BY_CODE: Record<string, string> = {
  GOAL_NOT_FOUND: ROOM_MESSAGES.GOAL_NOT_FOUND,
  INVALID_STATE: ROOM_MESSAGES.GOAL_INVALID_STATE,
};

const QUESTION_REFUSAL_BY_CODE: Record<string, string> = {
  RATE_LIMITED: ROOM_MESSAGES.QUESTION_RATE_LIMITED,
  QUESTION_NOT_FOUND: ROOM_MESSAGES.QUESTION_NOT_FOUND,
  OWN_QUESTION: ROOM_MESSAGES.OWN_QUESTION,
  NOT_ASKER: ROOM_MESSAGES.NOT_ASKER,
  MESSAGE_NOT_FOUND: ROOM_MESSAGES.MESSAGE_NOT_FOUND,
};

export type AckFailure = {
  code?: string;
  message?: string;
  local?: 'offline' | 'dropped' | 'timeout';
};

export function ackErrorText(res: AckFailure, overrides?: ErrorTexts): string {
  if ('local' in res && res.local) {
    return res.message || errorText(res, overrides);
  }
  return errorText(res, overrides);
}

export function getGoalErrorMessage(res: AckFailure): string {
  return ackErrorText(res, GOAL_REFUSAL_BY_CODE);
}

export function getQuestionErrorMessage(res: AckFailure): string {
  return ackErrorText(res, QUESTION_REFUSAL_BY_CODE);
}

const RECONNECT_REFUSAL_BY_CODE: Record<string, string> = {
  BANNED: ROOM_MESSAGES.MEMBER_BANNED,
  ROOM_CLOSED: 'This room was closed while you were away.',
  ROOM_NOT_FOUND: 'This room no longer exists.',
  NOT_A_MEMBER: 'You were removed from this room while you were away.',
  INVITE_REQUIRED: 'You need an invite to join this room.',
  ROOM_FULL: 'The room filled up while you were away.',
};

const PASS_ENDED = "You can't watch this room any more. Open it again to enter a new reason.";

export function getReconnectRefusalMessage(res: AckFailure, isLoggedVisit = false): string {
  // In a logged visit an invite or ban refusal means that the admin pass has run out.
  if (isLoggedVisit && NEEDS_PASS.has(res.code)) return PASS_ENDED;
  return ackErrorText(res, RECONNECT_REFUSAL_BY_CODE);
}

export function getMemberRemovedMessage(reason: string): string {
  if (reason === 'banned') return ROOM_MESSAGES.MEMBER_BANNED;
  if (reason === 'left_group') return ROOM_MESSAGES.MEMBER_LEFT_GROUP;
  return ROOM_MESSAGES.MEMBER_KICKED;
}
