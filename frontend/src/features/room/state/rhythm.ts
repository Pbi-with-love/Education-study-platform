import type { PomodoroState, RoomPhase } from '@nexus/contracts';

export function isBreakLive(timer: PomodoroState | null): boolean {
  return timer !== null && timer.cycleType !== 'focus';
}

export function isChatLocked(room: { phase: RoomPhase | null; timer: PomodoroState | null }): boolean {
  return room.phase === 'PROBLEM' && !isBreakLive(room.timer);
}

export function isFocusRunning(timer: PomodoroState | null): boolean {
  return timer?.status === 'running' && timer.cycleType === 'focus';
}

// The server keeps endsAt, so a reconnect in the same focus gives the same number.
function isSameFocus(prev: PomodoroState | null, next: PomodoroState | null): boolean {
  return isFocusRunning(prev) && isFocusRunning(next) && prev?.endsAt === next?.endsAt;
}

export function onTimerChange(
  prev: PomodoroState | null,
  next: PomodoroState | null,
  enabled: boolean,
): { fold: boolean; muteMic: boolean; hold: boolean; unfold: boolean } {
  const hold = enabled && isFocusRunning(next);
  const start = hold && !isSameFocus(prev, next);
  const unfold = enabled && isFocusRunning(prev) && !isFocusRunning(next);
  return { fold: start, muteMic: start, hold, unfold };
}

export function timerName(cycleType: PomodoroState['cycleType']): string {
  if (cycleType === 'focus') return 'Focus';
  if (cycleType === 'short_break') return 'Short break';
  return 'Long break';
}

/** What the live region says about a timer change, or null. */
export function timerAnnouncement(
  prev: PomodoroState | null,
  next: PomodoroState | null,
  { enabled, micWasOn }: { enabled: boolean; micWasOn: boolean },
): string | null {
  const said: string[] = [];
  const sameBreak = isBreakLive(prev) && prev?.cycleType === next?.cycleType;

  if (isFocusRunning(prev) && !isFocusRunning(next)) {
    said.push(next?.cycleType === 'focus' && !enabled ? 'Focus paused.' : 'Focus is over.');
  } else if (prev?.cycleType === 'focus' && !next) {
    said.push('Focus is over.');
  } else if (prev && isBreakLive(prev) && !sameBreak) {
    said.push(`${timerName(prev.cycleType)} is over.`);
  }

  if (isFocusRunning(next) && !isSameFocus(prev, next)) {
    if (!enabled) said.push('Focus started.');
    else if (micWasOn) said.push('Focus started. Chat is folded and your mic is off.');
    else said.push('Focus started. Chat is folded.');
  } else if (next && isBreakLive(next)) {
    const name = timerName(next.cycleType);
    if (sameBreak && prev?.status !== next.status) {
      said.push(`${name} ${next.status === 'paused' ? 'paused' : 'resumed'}.`);
    } else if (!sameBreak && next.status === 'running') {
      said.push(`${name} started. Chat is open.`);
    }
  }

  return said.length ? said.join(' ') : null;
}
