import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TypedSocket } from '../../src/types/socket';
import { usePomodoro } from '../../src/features/study-room/hooks/usePomodoro';
import { createFakeSocket } from '../helpers/fake-socket';

describe('hooks/usePomodoro', () => {
  let fakeSocket: ReturnType<typeof createFakeSocket>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
    fakeSocket = createFakeSocket();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts down every second when running and clears on pomodoro:ended', () => {
    const onStatusMessage = vi.fn();
    const { result, unmount } = renderHook(() =>
      usePomodoro({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        sessionId: 'session-1',
        onStatusMessage,
      }),
    );

    expect(fakeSocket.listenerCount('pomodoro:sync')).toBe(1);
    expect(fakeSocket.listenerCount('pomodoro:ended')).toBe(1);

    act(() => {
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 10 * 60 * 1000,
        remainingMs: null,
      });
    });

    expect(result.current.formattedTime).toBe('10:00');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.formattedTime).toBe('09:59');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current.formattedTime).toBe('09:57');

    act(() => {
      fakeSocket.trigger('pomodoro:ended', { roomId: 'room-1' });
    });

    expect(result.current.pomodoroState).toBeNull();
    expect(onStatusMessage).toHaveBeenCalledWith('Pomodoro session ended.');

    unmount();
    expect(fakeSocket.totalListenerCount()).toBe(0);
  });

  it('emits pomodoro:start, pause, resume, and cancel for host controls', () => {
    const { result } = renderHook(() =>
      usePomodoro({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        sessionId: 'session-1',
      }),
    );

    act(() => {
      result.current.setShowPomodoroMenu(true);
      result.current.handleStartPomodoro('focus', 25);
    });

    expect(result.current.showPomodoroMenu).toBe(false);
    expect(fakeSocket.emitted[0]).toEqual({
      event: 'pomodoro:start',
      args: [{ roomId: 'room-1', sessionId: 'session-1', cycleType: 'focus', durationMinutes: 25 }],
    });

    act(() => {
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 60_000,
        remainingMs: null,
      });
    });

    act(() => {
      result.current.handlePomodoroToggle();
    });
    expect(fakeSocket.emitted[1]).toEqual({
      event: 'pomodoro:pause',
      args: [{ roomId: 'room-1' }],
    });

    act(() => {
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'paused',
        endsAt: null,
        remainingMs: 30_000,
      });
    });

    act(() => {
      result.current.handlePomodoroToggle();
    });
    expect(fakeSocket.emitted[2]).toEqual({
      event: 'pomodoro:resume',
      args: [{ roomId: 'room-1' }],
    });

    act(() => {
      result.current.handlePomodoroCancel();
    });
    expect(fakeSocket.emitted[3]).toEqual({
      event: 'pomodoro:cancel',
      args: [{ roomId: 'room-1' }],
    });
  });
});
