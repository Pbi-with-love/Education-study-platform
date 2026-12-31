export type StayEndCause =
  | 'left'
  | 'closed'
  | 'kicked'
  | 'banned'
  | 'join_refused'
  | 'handshake_refused'
  | 'watch_ended';

/** Decide whether ending a stay opens the session summary or returns to the lobby. */
export function afterStay(cause: StayEndCause, isLurking: boolean): 'summary' | 'lobby' {
  if (!isLurking && (cause === 'left' || cause === 'closed')) {
    return 'summary';
  }
  return 'lobby';
}
