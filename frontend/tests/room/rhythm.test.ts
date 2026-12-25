import type { LiveParticipant, PomodoroState, RoomPhase } from '@nexus/contracts';
import { describe, expect, it } from 'vitest';
import { canTurnCameraOn, refusalText } from '../../src/features/room/state/entry';
import {
  isChatLocked,
  isFocusRunning,
  onTimerChange,
  timerName,
} from '../../src/features/room/state/rhythm';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';

function timer(
  cycleType: PomodoroState['cycleType'],
  status: 'running' | 'paused' = 'running',
  endsAt = 1_800_000_000_000,
): PomodoroState {
  return {
    status,
    cycleType,
    roomId: 'room-1',
    endsAt: status === 'running' ? endsAt : null,
    remainingMs: 25 * 60_000,
  };
}

const TIMERS: [string, PomodoroState | null][] = [
  ['no timer', null],
  ['running focus', timer('focus')],
  ['paused focus', timer('focus', 'paused')],
  ['running short break', timer('short_break')],
  ['paused short break', timer('short_break', 'paused')],
  ['running long break', timer('long_break')],
  ['paused long break', timer('long_break', 'paused')],
];
const PHASES: (RoomPhase | null)[] = ['PROBLEM', 'DISCUSSION', 'SOLUTION', 'SUMMARY', null];
const BREAK_NAMES = TIMERS.map(([name]) => name).filter((name) => name.includes('break'));

describe('chat lock (spec 028)', () => {
  const rows = PHASES.flatMap((phase) =>
    TIMERS.map(([name, state]) => ({
      phase,
      name,
      state,
      locked: phase === 'PROBLEM' && !BREAK_NAMES.includes(name),
    })),
  );

  it.each(rows)('phase $phase with $name: locked = $locked', ({ phase, state, locked }) => {
    expect(isChatLocked({ phase, timer: state })).toBe(locked);
  });
});

describe('focus and timer names (spec 028)', () => {
  it.each(TIMERS)('%s', (name, state) => {
    expect(isFocusRunning(state)).toBe(name === 'running focus');
  });

  it('names the three timers', () => {
    expect([timerName('focus'), timerName('short_break'), timerName('long_break')]).toEqual([
      'Focus',
      'Short break',
      'Long break',
    ]);
  });
});

describe('onTimerChange (design 2.3)', () => {
  const focus = timer('focus');
  const otherFocus = timer('focus', 'running', 1_800_000_999_000);
  const paused = timer('focus', 'paused');
  const rest = timer('short_break');
  const start = { fold: true, muteMic: true, hold: true, unfold: false };
  const same = { fold: false, muteMic: false, hold: true, unfold: false };
  const stop = { fold: false, muteMic: false, hold: false, unfold: true };
  const nothing = { fold: false, muteMic: false, hold: false, unfold: false };

  it.each([
    ['start', null, focus, start],
    ['resume', paused, focus, start],
    ['focus after a break', rest, focus, start],
    ['the same focus after a reconnect', focus, { ...focus }, same],
    ['another focus after a reconnect', focus, otherFocus, start],
    ['pause', focus, paused, stop],
    ['end or cancel', focus, null, stop],
    ['focus into a break', focus, rest, stop],
    ['no focus on either side', null, rest, nothing],
    ['a paused focus is cancelled', paused, null, nothing],
  ] as const)('%s', (_name, prev, next, actions) => {
    expect(onTimerChange(prev, next, true)).toEqual(actions);
  });

  it('entering in the middle of a focus is a start', () => {
    expect(onTimerChange(null, { ...focus, remainingMs: 60_000 }, true)).toEqual(start);
  });

  it.each([
    ['start', null, focus],
    ['end', focus, null],
    ['reconnect', focus, otherFocus],
  ] as const)('switched off: %s does nothing', (_name, prev, next) => {
    expect(onTimerChange(prev, next, false)).toEqual(nothing);
  });
});

describe('camera limit (spec 028)', () => {
  const me = fixtureSelfLiveParticipant.userId;
  const others = (count: number, extra: Partial<LiveParticipant> = {}): LiveParticipant[] =>
    Array.from({ length: count }, (_, i) => ({
      ...fixtureOtherLiveParticipant,
      userId: `user-cam-${i}`,
      socketId: `sock-cam-${i}`,
      isCameraOn: true,
      connected: true,
      ...extra,
    }));

  it.each([
    [3, true],
    [4, false],
    [5, false],
  ])('%i other cameras on: allowed = %s', (count, allowed) => {
    expect(canTurnCameraOn(others(count), me)).toBe(allowed);
  });

  it('does not count people who are disconnected or have the camera off', () => {
    const list = [
      ...others(3),
      ...others(1, { userId: 'gone', connected: false }),
      ...others(1, { userId: 'dark', isCameraOn: false }),
    ];
    expect(canTurnCameraOn(list, me)).toBe(true);
  });

  it('does not count my own camera', () => {
    const list = [...others(3), { ...fixtureSelfLiveParticipant, isCameraOn: true }];
    expect(canTurnCameraOn(list, me)).toBe(true);
  });
});

describe('refusal texts (spec 028)', () => {
  it.each([
    ['ROOM_FULL', 'This room is full. You can still watch silently.'],
    ['ROOM_CLOSED', 'This room is closed.'],
    ['BANNED', 'You are banned from this room.'],
    ['INVITE_REQUIRED', 'This room is private. You need an invite link.'],
    ['INVITE_INVALID', 'This invite link no longer works. Ask the host for a new one.'],
    ['ROOM_NOT_FOUND', 'We could not find this room.'],
  ] as const)('%s', (code, text) => {
    expect(refusalText(code)).toBe(text);
  });
});
