import type { PomodoroState, RoomPhase } from '@nexus/contracts';

// Stub for spec 028; the tests in tests/room/rhythm.test.ts describe it.
export function isChatLocked(_room: { phase: RoomPhase | null; timer: PomodoroState | null }): boolean {
  throw new Error('not implemented');
}

export function isFocusRunning(_timer: PomodoroState | null): boolean {
  throw new Error('not implemented');
}

export function onTimerChange(
  _prev: PomodoroState | null,
  _next: PomodoroState | null,
  _enabled: boolean,
): { fold: boolean; muteMic: boolean; hold: boolean; unfold: boolean } {
  throw new Error('not implemented');
}

export function timerName(_cycleType: PomodoroState['cycleType']): string {
  throw new Error('not implemented');
}
