import type { PomodoroState, RoomPhase } from '@nexus/contracts';

// Stub for spec 028; the tests in tests/room/rhythm.test.ts describe it.
export function isChatLocked(room: { phase: RoomPhase | null; timer: PomodoroState | null }): boolean {
  if (room.phase !== 'PROBLEM') return false;
  if (room.timer && ['short_break', 'long_break'].includes(room.timer.cycleType)) return false;
  return true;
}

export function isFocusRunning(timer: PomodoroState | null): boolean {
  return Boolean(timer && timer.status === 'running' && timer.cycleType === 'focus');
}

export function onTimerChange(
  prev: PomodoroState | null,
  next: PomodoroState | null,
  enabled: boolean,
): { fold: boolean; muteMic: boolean; hold: boolean; unfold: boolean } {
  if (!enabled) return { fold: false, muteMic: false, hold: false, unfold: false };
  if (isFocusRunning(next)) {
    if (next && isFocusRunning(prev) && prev?.endsAt === next.endsAt) {
      return { fold: false, muteMic: false, hold: true, unfold: false };
    }
    return { fold: true, muteMic: true, hold: true, unfold: false };
  }
  if (isFocusRunning(prev)) {
    if (next?.status === 'running' && next.cycleType !== 'focus') {
      return { fold: false, muteMic: false, hold: false, unfold: true };
    }
    return { fold: false, muteMic: false, hold: false, unfold: true };
  }
  if (prev?.status === 'paused' && next === null) {
    return { fold: false, muteMic: false, hold: false, unfold: false };
  }
  return { fold: false, muteMic: false, hold: false, unfold: false };
}

export function timerName(cycleType: PomodoroState['cycleType']): string {
  if (cycleType === 'focus') return 'Focus';
  if (cycleType === 'short_break') return 'Short break';
  return 'Long break';
}
