import { act, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { fixturePublicRoom } from '../helpers/fixtures';
import {
  QUICK_STUDY_DURATIONS,
  formatQuickStudyTime,
  useQuickStudy,
} from '../../src/features/explore/useQuickStudy';

describe('Spec 077: useQuickStudy deterministic clock behaviour', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('supports 25, 50 and 90 minute blocks with explicit start only', () => {
    expect(QUICK_STUDY_DURATIONS).toEqual([25, 50, 90]);
    const { result } = renderHook(() => useQuickStudy());

    expect(result.current.status).toBe('idle');
    expect(result.current.durationMinutes).toBe(25);
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('25:00');

    act(() => result.current.selectDuration(50));
    expect(result.current.status).toBe('idle');
    expect(result.current.durationMinutes).toBe(50);
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('50:00');

    act(() => result.current.selectDuration(90));
    expect(result.current.status).toBe('idle');
    expect(result.current.durationMinutes).toBe(90);
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('90:00');

    // Does not auto-start as time passes while idle
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current.status).toBe('idle');
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('90:00');
  });

  it('refuses duration changes while running or paused', () => {
    const { result } = renderHook(() => useQuickStudy());

    act(() => result.current.selectDuration(50));
    act(() => result.current.start());
    expect(result.current.status).toBe('running');

    act(() => result.current.selectDuration(25));
    expect(result.current.durationMinutes).toBe(50);
    expect(result.current.status).toBe('running');

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    act(() => result.current.pause());
    expect(result.current.status).toBe('paused');
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('49:55');

    act(() => result.current.selectDuration(90));
    expect(result.current.durationMinutes).toBe(50);
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('49:55');
  });

  it('pauses, resumes, ends and restarts without duplicate ticks', () => {
    const { result } = renderHook(() => useQuickStudy());

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('24:57');

    // Pause freezes remaining time
    act(() => result.current.pause());
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current.status).toBe('paused');
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('24:57');

    // Resume continues smoothly without duplicate ticks
    act(() => result.current.resume());
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(result.current.status).toBe('running');
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('24:55');

    // End resets to idle, then start again runs cleanly
    act(() => result.current.end());
    expect(result.current.status).toBe('idle');
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('25:00');

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('24:56');
  });

  it('computes from an absolute deadline, reconciles after tab suspension, clamps at zero and finishes once', () => {
    let nowMs = Date.parse('2026-12-27T10:00:00.000Z');
    const { result } = renderHook(() => useQuickStudy({ now: () => nowMs }));

    act(() => result.current.selectDuration(25));
    act(() => result.current.start());
    expect(result.current.completionCount).toBe(0);

    // Simulate tab suspension: clock jumps 20 minutes without interval ticks
    nowMs += 20 * 60_000;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current.status).toBe('running');
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('05:00');

    // Jump past the absolute deadline by 10 minutes
    nowMs += 10 * 60_000;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current.status).toBe('finished');
    expect(result.current.remainingMs).toBe(0);
    expect(formatQuickStudyTime(result.current.remainingMs)).toBe('00:00');
    expect(result.current.completionCount).toBe(1);

    // Further ticks or visibility events do not increment completionCount again
    nowMs += 5 * 60_000;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current.completionCount).toBe(1);
    expect(result.current.remainingMs).toBe(0);
  });

  it('cleans up active intervals and listeners on unmount', () => {
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const removeDocSpy = vi.spyOn(document, 'removeEventListener');
    const { result, unmount } = renderHook(() => useQuickStudy());

    act(() => result.current.start());
    unmount();

    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(removeDocSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    clearIntervalSpy.mockRestore();
    removeDocSpy.mockRestore();
  });
});

describe('Spec 077: Quick study UI on Explore', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    window.sessionStorage.clear();
    stub = installAppStub();
  });

  afterEach(() => {
    vi.useRealTimers();
    setAccessToken(null);
    stub.restore();
  });

  async function openExplore() {
    const view = renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });
    return view;
  }

  it('mounts compact Quick study trigger at the start of FilterBar with solo/ephemeral labels and zero side effects', async () => {
    const user = userEvent.setup();
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    await openExplore();

    const callsBefore = stub.calls.length;
    const trigger = screen.getByRole('button', { name: /Quick study/i });
    const topicSelect = screen.getByRole('combobox', { name: 'Topic' });

    // Mounted before filters in document order
    expect(
      trigger.compareDocumentPosition(topicSelect) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: /Quick study/i });
    expect(dialog).toBeInTheDocument();

    // Offers 25, 50, 90 min and explicit Start only
    expect(within(dialog).getByRole('button', { name: /25 min/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByRole('button', { name: /50 min/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /90 min/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Start$/i })).toBeInTheDocument();

    // Clearly labels solo use, no progress credit, and leaving/refreshing ends timer
    expect(dialog).toHaveTextContent(/solo/i);
    expect(dialog).toHaveTextContent(/progress/i);
    expect(dialog).toHaveTextContent(/leaving Explore|refreshing/i);

    // No extra API calls, socket emits, or storage writes
    expect(stub.calls.length).toBe(callsBefore);
    expect(fakeSocket.emitted).toHaveLength(0);
    expect(setItemSpy).not.toHaveBeenCalled();
    setItemSpy.mockRestore();
  });

  it('keeps remaining time visible when collapsed, preserves focus return on Escape, and survives filter/search updates', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await openExplore();

    const trigger = screen.getByRole('button', { name: /Quick study/i });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: /Quick study/i });
    await user.click(within(dialog).getByRole('button', { name: /50 min/i }));
    await user.click(within(dialog).getByRole('button', { name: /^Start$/i }));

    // Duration buttons are disabled while running
    expect(within(dialog).getByRole('button', { name: /25 min/i })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /90 min/i })).toBeDisabled();

    // No per-second screen-reader status announcements while running
    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toHaveTextContent('');

    // Advance 5 seconds and collapse with Escape -> focus returns to trigger & remaining time stays visible
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(statusRegion).toHaveTextContent('');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveTextContent(/49:5[0-5]/);

    // Filtering and searching on Explore keeps the timer running
    await user.click(screen.getByRole('combobox', { name: 'Level' }));
    await user.click(await screen.findByRole('option', { name: 'Beginner' }));
    await waitFor(() => expect(window.location.search).toContain('level=beginner'));

    expect(screen.getByRole('button', { name: /Quick study/i })).toHaveTextContent(/49:5/);

    // Clear filters also preserves the running timer
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(screen.getByRole('button', { name: /Quick study/i })).toHaveTextContent(/49:/);

    // Normal room discovery still works
    expect(screen.getByRole('heading', { name: fixturePublicRoom.title })).toBeInTheDocument();
  });

  it('announces completion once via accessible status and offers clear restart', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await openExplore();

    await user.click(screen.getByRole('button', { name: /Quick study/i }));
    const dialog = screen.getByRole('dialog', { name: /Quick study/i });
    await user.click(within(dialog).getByRole('button', { name: /^Start$/i }));

    // Jump to completion
    await act(async () => {
      await vi.advanceTimersByTimeAsync(25 * 60_000 + 1_000);
    });

    expect(within(dialog).getByText('00:00')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/complete|finished/i);

    const restartBtn = within(dialog).getByRole('button', { name: /Start again/i });
    expect(restartBtn).toBeInTheDocument();

    // Restarting clears completion status and begins a fresh 25-minute block
    await user.click(restartBtn);
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(within(dialog).getByText('25:00')).toBeInTheDocument();
  });

  it('cleans up cleanly when unmounted without errors', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const view = await openExplore();

    await user.click(screen.getByRole('button', { name: /Quick study/i }));
    await user.click(screen.getByRole('button', { name: /^Start$/i }));
    view.unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(fakeSocket.emitted).toHaveLength(0);
  });
});
