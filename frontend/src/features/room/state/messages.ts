export const ROOM_MESSAGES = {
  REFRESH_401: 'Your session has ended. Please log in again.',
  HANDSHAKE_REFUSED: 'We could not reconnect you. Join the room again.',
  MEMBER_KICKED: 'You were removed from this room. You can join it again.',
  MEMBER_BANNED: 'You are banned from this room.',
  OFFLINE: 'You are offline. Try again when you are back in the room.',
  RECONNECTING_BANNER: 'Connection lost. Reconnecting...',
  BACK_SAME_SESSION: 'You are back in the room.',
  BACK_NEW_SESSION: 'The last session ended while you were away. You are in a new one.',
  CONNECTED_LIVE: 'Connected live. Voice, camera, and chat are now active.',
  LEFT_ROOM: 'You left the room. Pick up another session whenever you are ready.',
  DEFAULT_LOBBY: 'Choose a room from your history or create a fresh session.',
  ACK_TIMEOUT: 'Request timed out. Please try again.',
  ACK_DROPPED: 'Connection lost before the server could respond.',
  UNCONFIRMED_MESSAGE: 'We could not confirm this message.',
} as const;

export const RECONNECT_REFUSAL_BY_CODE: Record<string, string> = {
  BANNED: ROOM_MESSAGES.MEMBER_BANNED,
  ROOM_CLOSED: 'This room was closed while you were away.',
  ROOM_NOT_FOUND: 'This room no longer exists.',
  NOT_A_MEMBER: 'You were removed from this room while you were away.',
  INVITE_REQUIRED: 'You need an invite to join this room.',
  ROOM_FULL: 'The room filled up while you were away.',
};

export function getReconnectRefusalMessage(
  code: string | undefined,
  serverMessage?: string,
): string {
  if (code && code in RECONNECT_REFUSAL_BY_CODE) {
    return RECONNECT_REFUSAL_BY_CODE[code];
  }
  return serverMessage || ROOM_MESSAGES.HANDSHAKE_REFUSED;
}

export function getMemberRemovedMessage(reason: string): string {
  if (reason === 'banned') return ROOM_MESSAGES.MEMBER_BANNED;
  return ROOM_MESSAGES.MEMBER_KICKED;
}
