import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RoomCallView,
  canPublishMedia,
  canSeeWatchDetails,
  canViewSharedScreen,
  formatCountLine,
  formatWatchCount,
  getAvatarInitials,
  getJoinNotice,
  selectPhoneVisibleTiles,
  type CallViewCallbacks,
  type RoomCallViewProps,
} from '../../src/features/room/components/call';
import {
  SAMPLE_LONG_NAME_PARTICIPANTS,
  SAMPLE_PARTICIPANTS,
  SAMPLE_ROOM,
  SAMPLE_TIMER,
  SAMPLE_WATCHERS,
} from '../fixtures/087A/sampleData';

function createCallbacks(): Required<CallViewCallbacks> {
  return {
    onJoinCall: vi.fn(),
    onCancelJoin: vi.fn(),
    onLeaveCall: vi.fn(),
    onPlayAudio: vi.fn(),
    onToggleMic: vi.fn(),
    onPreviewCamera: vi.fn(),
    onCancelCameraPreview: vi.fn(),
    onShareCamera: vi.fn(),
    onStopCamera: vi.fn(),
    onShareScreen: vi.fn(),
    onStopScreenShare: vi.fn(),
    onKeepListening: vi.fn(),
    onRetry: vi.fn(),
    onToggleDeepFocus: vi.fn(),
    onOpenPlan: vi.fn(),
    onOpenChat: vi.fn(),
    onLeaveRoom: vi.fn(),
    onTogglePreviewLock: vi.fn(),
    onFoldChange: vi.fn(),
  };
}

function makeProps(overrides: Partial<RoomCallViewProps> = {}): RoomCallViewProps {
  return {
    role: 'host',
    room: SAMPLE_ROOM,
    timer: SAMPLE_TIMER,
    call: {
      status: 'connected',
      inCallCount: 4,
    },
    media: {
      isMicOn: false,
      isCameraOn: false,
      isScreenSharing: false,
      cameraSlotFull: false,
      canShareScreen: true,
    },
    participants: SAMPLE_PARTICIPANTS,
    watch: {
      count: 1,
      watchers: [SAMPLE_WATCHERS[0]],
      previewLocked: false,
      previewPending: false,
    },
    sharedScreen: null,
    cameraPreview: { status: 'closed' },
    isDeepFocus: false,
    isCallColumnFolded: false,
    studyArea: <div data-testid="preserved-2d-study-area">Existing 2D study room content</div>,
    callbacks: createCallbacks(),
    layout: 'desktop',
    ...overrides,
  };
}

function mockMatchMedia(desktop: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let matches = desktop;

  const mql = {
    get matches() {
      return matches;
    },
    media: '(min-width: 1024px)',
    onchange: null,
    addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    addListener: (cb: (event: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeListener: (cb: (event: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    dispatchEvent: () => true,
  };

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation(() => mql),
  });

  return {
    setDesktop(next: boolean) {
      matches = next;
      const event = { matches: next, media: '(min-width: 1024px)' } as MediaQueryListEvent;
      for (const listener of listeners) listener(event);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Spec 087A pure callRules helpers', () => {
  it('enforces role visibility and publish permissions', () => {
    expect(canSeeWatchDetails('host')).toBe(true);
    expect(canSeeWatchDetails('member')).toBe(false);
    expect(canSeeWatchDetails('watch')).toBe(false);

    expect(canPublishMedia('host')).toBe(true);
    expect(canPublishMedia('member')).toBe(true);
    expect(canPublishMedia('watch')).toBe(false);

    const screenSample = { presenterId: 'u-1', presenterName: 'Minh' };
    expect(canViewSharedScreen('host', screenSample)).toBe(true);
    expect(canViewSharedScreen('member', screenSample)).toBe(true);
    expect(canViewSharedScreen('watch', screenSample)).toBe(false);
    expect(canViewSharedScreen('host', null)).toBe(false);
  });

  it('calculates phone 2-tile windows and overflow deterministically', () => {
    expect(selectPhoneVisibleTiles([], 0, 2)).toEqual({
      visible: [],
      overflowCount: 0,
      hasOverflow: false,
      totalPages: 0,
      safeOffset: 0,
    });

    const single = selectPhoneVisibleTiles(SAMPLE_PARTICIPANTS.slice(0, 1), 0, 2);
    expect(single.visible).toHaveLength(1);
    expect(single.hasOverflow).toBe(false);
    expect(single.overflowCount).toBe(0);

    const pair = selectPhoneVisibleTiles(SAMPLE_PARTICIPANTS.slice(0, 2), 0, 2);
    expect(pair.visible).toHaveLength(2);
    expect(pair.hasOverflow).toBe(false);
    expect(pair.overflowCount).toBe(0);

    const fourPage1 = selectPhoneVisibleTiles(SAMPLE_PARTICIPANTS, 0, 2);
    expect(fourPage1.visible.map((p) => p.userId)).toEqual(['u-minh', 'u-linh']);
    expect(fourPage1.hasOverflow).toBe(true);
    expect(fourPage1.overflowCount).toBe(2);
    expect(fourPage1.totalPages).toBe(2);

    const fourPage2 = selectPhoneVisibleTiles(SAMPLE_PARTICIPANTS, 2, 2);
    expect(fourPage2.visible.map((p) => p.userId)).toEqual(['u-mai', 'u-you']);
    expect(fourPage2.safeOffset).toBe(2);

    const clamped = selectPhoneVisibleTiles(SAMPLE_PARTICIPANTS, 99, 2);
    expect(clamped.visible.map((p) => p.userId)).toEqual(['u-mai', 'u-you']);
    expect(clamped.safeOffset).toBe(2);

    const negative = selectPhoneVisibleTiles(SAMPLE_PARTICIPANTS, -4, 2);
    expect(negative.visible.map((p) => p.userId)).toEqual(['u-minh', 'u-linh']);
    expect(negative.safeOffset).toBe(0);
  });

  it('formats counts, initials, and pre-join privacy notices cleanly', () => {
    expect(getAvatarInitials('Minh Tran')).toBe('MT');
    expect(getAvatarInitials('Linh')).toBe('L');
    expect(getAvatarInitials('   ')).toBe('');
    expect(formatCountLine(4, 6)).toBe('4 online · up to 6');
    expect(formatWatchCount(1)).toBe('1 watching');
    expect(formatWatchCount(3)).toBe('3 watching');
    expect(formatWatchCount(0)).toBe('0 watching');

    expect(getJoinNotice('member', false)).toMatch(/mic and camera stay off/i);
    expect(getJoinNotice('member', false)).toMatch(/viewers/i);
    expect(getJoinNotice('member', true)).toMatch(/mic and camera stay off/i);
    expect(getJoinNotice('watch', false)).toMatch(/hear audio and see cameras only/i);
  });
});

describe('Spec 087A Desktop layout (web_table reference)', () => {
  it('preserves the 2D study area, renders dark right column, call count, named tiles with mute indicators, and distinct bottom controls', () => {
    render(<RoomCallView {...makeProps()} />);

    expect(screen.getByTestId('preserved-2d-study-area')).toBeInTheDocument();
    expect(screen.getByText('English Club')).toBeInTheDocument();
    expect(screen.getByText('4 online · up to 6')).toBeInTheDocument();
    expect(screen.getByText('24:38')).toBeInTheDocument();
    expect(screen.getByText(/Focus · Problem/)).toBeInTheDocument();

    expect(screen.getByText('Study together')).toBeInTheDocument();
    expect(screen.getByText('4 in call')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Leave call/i })).toBeInTheDocument();

    for (const participant of SAMPLE_PARTICIPANTS) {
      expect(screen.getByText(participant.displayName)).toBeInTheDocument();
    }
    expect(screen.getAllByText('Mic off').length).toBeGreaterThanOrEqual(4);

    // Distinct bottom controls
    expect(screen.getByRole('button', { name: /Deep focus/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: /^Cam off$/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: /^Plan$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Chat$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^More$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Leave room$/i })).toBeInTheDocument();
  });

  it('falls back cleanly to initials when avatar image is missing or errors', () => {
    render(
      <RoomCallView
        {...makeProps({
          participants: [
            {
              userId: 'u-broken',
              displayName: 'Minh Tran',
              avatarUrl: 'https://example.invalid/avatar.png',
              isMicOn: true,
              isCameraOn: false,
              connected: true,
            },
          ],
        })}
      />,
    );

    const img = screen.getByAltText('Minh Tran');
    fireEvent.error(img);

    expect(screen.queryByAltText('Minh Tran')).not.toBeInTheDocument();
    expect(screen.getByText('MT')).toBeInTheDocument();
    expect(screen.getByText('Mic on')).toBeInTheDocument();
  });

  it('folds the right column while keeping expand control and active device state accessible', async () => {
    const user = userEvent.setup();
    const callbacks = createCallbacks();
    const { rerender } = render(<RoomCallView {...makeProps({ callbacks })} />);

    const foldBtn = screen.getByRole('button', { name: /Fold call panel/i });
    expect(foldBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(foldBtn);
    expect(callbacks.onFoldChange).toHaveBeenCalledWith(true);

    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          isCallColumnFolded: true,
          media: { isMicOn: true, isCameraOn: false, isScreenSharing: true, canShareScreen: true },
        })}
      />,
    );

    const expandBtn = screen.getByRole('button', { name: /Expand call panel/i });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    // Video tiles unmount while folded, yet Stop sharing remains directly reachable
    expect(screen.queryByText('Minh')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stop sharing/i })).toBeInTheDocument();
  });
});

describe('Spec 087A Phone layout (web_table_phone reference) and zero duplicate controls', () => {
  it('renders timer, separate exits, two tiles, More people overflow, Deep focus, and bottom controls without duplicates', async () => {
    const user = userEvent.setup();
    render(<RoomCallView {...makeProps({ layout: 'phone' })} />);

    expect(screen.getByTestId('preserved-2d-study-area')).toBeInTheDocument();
    expect(screen.getByText('24:38')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Leave room$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Leave call$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Mic off$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Cam off$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Deep focus$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Plan$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Chat$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^More$/i })).toHaveLength(1);

    // Exactly two tiles visible on phone when four participants exist
    const tiles = document.querySelectorAll('[data-slot="call-video-tile"]');
    expect(tiles).toHaveLength(2);
    expect(screen.getByText('Minh')).toBeInTheDocument();
    expect(screen.getByText('Linh')).toBeInTheDocument();
    expect(screen.queryByText('Mai')).not.toBeInTheDocument();

    // More people opens overflow sheet showing all participants
    const morePeopleBtn = screen.getByRole('button', { name: /More people/i });
    await user.click(morePeopleBtn);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Mai')).toBeInTheDocument();
    expect(within(dialog).getByText('You')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('prioritizes a supplied shared screen on phone for seated users', () => {
    render(
      <RoomCallView
        {...makeProps({
          layout: 'phone',
          sharedScreen: {
            presenterId: 'u-minh',
            presenterName: 'Minh',
            label: 'Grammar Notes',
            contentNode: <div data-testid="shared-screen-frame">Shared screen content</div>,
          },
        })}
      />,
    );

    expect(screen.getByTestId('shared-screen-frame')).toBeInTheDocument();
    expect(screen.getByText(/Minh is sharing screen/i)).toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="call-video-tile"]')).toHaveLength(0);
  });

  it('avoids duplicate focusable controls across auto layout viewport transitions', () => {
    const media = mockMatchMedia(true);
    render(<RoomCallView {...makeProps({ layout: 'auto' })} />);

    expect(screen.getAllByRole('button', { name: /^Leave room$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Leave call$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Mic off$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Deep focus$/i })).toHaveLength(1);

    act(() => {
      media.setDesktop(false);
    });

    expect(screen.getAllByRole('button', { name: /^Leave room$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Leave call$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Mic off$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Deep focus$/i })).toHaveLength(1);
    expect(document.querySelectorAll('[data-slot="call-video-tile"]')).toHaveLength(2);
  });
});

describe('Spec 087A Controlled props, lifecycle states, and callback isolation', () => {
  it('emits Join video once, keeps mic and camera off initially, and never flips labels without confirmed prop updates', async () => {
    const user = userEvent.setup();
    const callbacks = createCallbacks();
    const { rerender } = render(
      <RoomCallView
        {...makeProps({
          callbacks,
          call: { status: 'idle', inCallCount: 0 },
          media: { isMicOn: false, isCameraOn: false, isScreenSharing: false },
        })}
      />,
    );

    const joinBtn = screen.getByRole('button', { name: /Join video/i });
    await user.click(joinBtn);
    expect(callbacks.onJoinCall).toHaveBeenCalledTimes(1);

    // Mic & camera disabled while idle and emit nothing
    const idleMic = screen.getByRole('button', { name: /^Mic off$/i });
    const idleCam = screen.getByRole('button', { name: /^Cam off$/i });
    expect(idleMic).toBeDisabled();
    expect(idleCam).toBeDisabled();
    await user.click(idleMic);
    await user.click(idleCam);
    expect(callbacks.onToggleMic).not.toHaveBeenCalled();
    expect(callbacks.onPreviewCamera).not.toHaveBeenCalled();

    // Parent confirms connected; clicking Mic emits intent but button stays Mic off until confirmed
    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          call: { status: 'connected', inCallCount: 4 },
          media: { isMicOn: false, isCameraOn: false, isScreenSharing: false },
        })}
      />,
    );

    const micBtn = screen.getByRole('button', { name: /^Mic off$/i });
    await user.click(micBtn);
    expect(callbacks.onToggleMic).toHaveBeenCalledWith(true);
    // Still unconfirmed -> must still show Mic off & aria-pressed=false
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Parent confirms mic on
    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          call: { status: 'connected', inCallCount: 4 },
          media: { isMicOn: true, isCameraOn: false, isScreenSharing: false },
        })}
      />,
    );
    expect(screen.getByRole('button', { name: /^Mic on$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('handles connecting with Cancel, Play audio, private Preview camera before Share camera, and Share/Stop screen', async () => {
    const user = userEvent.setup();
    const callbacks = createCallbacks();

    const { rerender } = render(
      <RoomCallView
        {...makeProps({
          callbacks,
          call: { status: 'connecting', inCallCount: 0 },
        })}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(/connecting/i);
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(callbacks.onCancelJoin).toHaveBeenCalledTimes(1);

    // Connected + Play audio blocked
    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          call: { status: 'connected', inCallCount: 4, audioPlaybackBlocked: true },
        })}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Play audio/i }));
    expect(callbacks.onPlayAudio).toHaveBeenCalledTimes(1);

    // Private camera preview before sharing camera
    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    expect(callbacks.onPreviewCamera).toHaveBeenCalledTimes(1);
    expect(callbacks.onShareCamera).not.toHaveBeenCalled();

    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          cameraPreview: {
            status: 'open',
            previewNode: <div data-testid="private-cam-frame">Private preview</div>,
          },
        })}
      />,
    );

    const previewDialog = screen.getByRole('dialog', { name: /Private camera preview/i });
    expect(within(previewDialog).getByTestId('private-cam-frame')).toBeInTheDocument();
    expect(within(previewDialog).getByText(/only you can see/i)).toBeInTheDocument();

    await user.click(within(previewDialog).getByRole('button', { name: /Share camera/i }));
    expect(callbacks.onShareCamera).toHaveBeenCalledTimes(1);

    // Cancel and Escape in private camera preview emit onCancelCameraPreview
    await user.click(within(previewDialog).getByRole('button', { name: /^Cancel$/i }));
    expect(callbacks.onCancelCameraPreview).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    expect(callbacks.onCancelCameraPreview).toHaveBeenCalledTimes(2);

    // Screen share and always-reachable Stop sharing
    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          cameraPreview: { status: 'closed' },
          media: { isMicOn: false, isCameraOn: true, isScreenSharing: false, canShareScreen: true },
        })}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Share screen/i }));
    expect(callbacks.onShareScreen).toHaveBeenCalledTimes(1);

    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          media: { isMicOn: false, isCameraOn: true, isScreenSharing: true, canShareScreen: true },
        })}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Stop sharing/i }));
    expect(callbacks.onStopScreenShare).toHaveBeenCalledTimes(1);

    // Confirm Stop camera when camera is confirmed on
    await user.click(screen.getByRole('button', { name: /^Cam on$/i }));
    expect(callbacks.onStopCamera).toHaveBeenCalledTimes(1);
  });

  it('handles full camera slots with Keep listening, retryable errors, and unavailable states', async () => {
    const user = userEvent.setup();
    const callbacks = createCallbacks();

    const { rerender } = render(
      <RoomCallView
        {...makeProps({
          callbacks,
          media: {
            isMicOn: false,
            isCameraOn: false,
            isScreenSharing: false,
            cameraSlotFull: true,
          },
        })}
      />,
    );

    expect(screen.getByText(/No camera slots available/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cam off$/i })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Keep listening/i }));
    expect(callbacks.onKeepListening).toHaveBeenCalledTimes(1);

    // Retryable error in live alert region
    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          call: {
            status: 'error',
            inCallCount: 0,
            error: { message: 'Call interrupted. Try reconnecting.', retryable: true },
          },
        })}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/Call interrupted/i);
    await user.click(screen.getByRole('button', { name: /^Retry$/i }));
    expect(callbacks.onRetry).toHaveBeenCalledTimes(1);

    // Unavailable state disables join/media
    rerender(
      <RoomCallView
        {...makeProps({
          callbacks,
          call: {
            status: 'unavailable',
            inCallCount: 0,
            unavailableReason: 'Video service unavailable.',
          },
        })}
      />,
    );
    expect(screen.getByText(/Video service unavailable/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Join video/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeDisabled();
  });

  it('keeps Leave call strictly separate from Leave room and ensures disabled controls emit nothing', async () => {
    const user = userEvent.setup();
    const callbacks = createCallbacks();

    const { rerender } = render(<RoomCallView {...makeProps({ callbacks })} />);

    await user.click(screen.getByRole('button', { name: /^Leave call$/i }));
    expect(callbacks.onLeaveCall).toHaveBeenCalledTimes(1);
    expect(callbacks.onLeaveRoom).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /^Leave room$/i }));
    expect(callbacks.onLeaveRoom).toHaveBeenCalledTimes(1);
    expect(callbacks.onLeaveCall).toHaveBeenCalledTimes(1);

    // Disabled controls emit nothing
    const disabledCallbacks = createCallbacks();
    rerender(
      <RoomCallView
        {...makeProps({
          callbacks: disabledCallbacks,
          call: { status: 'connected', inCallCount: 4, audioPlaybackBlocked: true },
          disabledControls: {
            leaveCall: true,
            leaveRoom: true,
            mic: true,
            camera: true,
            shareScreen: true,
            deepFocus: true,
            plan: true,
            chat: true,
            playAudio: true,
            previewLock: true,
          },
        })}
      />,
    );

    for (const btn of [
      screen.getByRole('button', { name: /^Leave call$/i }),
      screen.getByRole('button', { name: /^Leave room$/i }),
      screen.getByRole('button', { name: /^Mic off$/i }),
      screen.getByRole('button', { name: /^Cam off$/i }),
      screen.getByRole('button', { name: /Share screen/i }),
      screen.getByRole('button', { name: /Deep focus/i }),
      screen.getByRole('button', { name: /^Plan$/i }),
      screen.getByRole('button', { name: /^Chat$/i }),
      screen.getByRole('button', { name: /Play audio/i }),
      screen.getByRole('switch', { name: /Preview lock/i }),
    ]) {
      expect(btn).toBeDisabled();
      await user.click(btn);
    }

    expect(disabledCallbacks.onLeaveCall).not.toHaveBeenCalled();
    expect(disabledCallbacks.onLeaveRoom).not.toHaveBeenCalled();
    expect(disabledCallbacks.onToggleMic).not.toHaveBeenCalled();
    expect(disabledCallbacks.onPreviewCamera).not.toHaveBeenCalled();
    expect(disabledCallbacks.onShareScreen).not.toHaveBeenCalled();
    expect(disabledCallbacks.onToggleDeepFocus).not.toHaveBeenCalled();
    expect(disabledCallbacks.onOpenPlan).not.toHaveBeenCalled();
    expect(disabledCallbacks.onOpenChat).not.toHaveBeenCalled();
    expect(disabledCallbacks.onPlayAudio).not.toHaveBeenCalled();
    expect(disabledCallbacks.onTogglePreviewLock).not.toHaveBeenCalled();
  });
});

describe('Spec 087A Watch privacy, role transitions, and receive-only enforcement', () => {
  it('keeps Watch count separate from participants, shows viewer names and preview lock only to host, and strips private DOM on role change', async () => {
    const user = userEvent.setup();
    const callbacks = createCallbacks();
    const secretWatchers = [
      { userId: 'secret-watcher-1', displayName: 'Viewer Secret Alice' },
      { userId: 'secret-watcher-2', displayName: 'Viewer Secret Bob' },
    ];
    const secretScreen = {
      presenterId: 'u-minh',
      presenterName: 'Minh',
      label: 'Confidential Exam Key',
      contentNode: <div>CONFIDENTIAL_SCREEN_PAYLOAD</div>,
    };

    const { rerender, container } = render(
      <RoomCallView
        {...makeProps({
          role: 'host',
          callbacks,
          watch: {
            count: 2,
            watchers: secretWatchers,
            previewLocked: false,
            previewPending: false,
          },
          sharedScreen: secretScreen,
        })}
      />,
    );

    // Watch count separate from online (4) and in-call (4)
    expect(screen.getByText('4 online · up to 6')).toBeInTheDocument();
    expect(screen.getByText('4 in call')).toBeInTheDocument();
    expect(screen.getAllByText(/2 watching/i).length).toBeGreaterThanOrEqual(1);

    // Host sees watcher names and preview lock switch
    expect(screen.getByText('Viewer Secret Alice')).toBeInTheDocument();
    expect(screen.getByText('Viewer Secret Bob')).toBeInTheDocument();
    const previewSwitch = screen.getByRole('switch', { name: /Preview lock/i });
    expect(previewSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(previewSwitch);
    expect(callbacks.onTogglePreviewLock).toHaveBeenCalledWith(true);

    // Pending confirmation disables the host preview lock switch
    rerender(
      <RoomCallView
        {...makeProps({
          role: 'host',
          callbacks,
          watch: {
            count: 2,
            watchers: secretWatchers,
            previewLocked: true,
            previewPending: true,
          },
          sharedScreen: secretScreen,
        })}
      />,
    );
    expect(screen.getByRole('switch', { name: /Preview lock/i })).toBeDisabled();
    expect(screen.getByRole('switch', { name: /Preview lock/i })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // Role changes from host -> member while props STILL pass watchers: DOM must strip every trace
    rerender(
      <RoomCallView
        {...makeProps({
          role: 'member',
          callbacks,
          watch: {
            count: 2,
            watchers: secretWatchers,
            previewLocked: false,
            previewPending: false,
          },
          sharedScreen: secretScreen,
        })}
      />,
    );

    expect(screen.getAllByText(/2 watching/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('switch', { name: /Preview lock/i })).not.toBeInTheDocument();
    expect(container.innerHTML).not.toContain('Viewer Secret Alice');
    expect(container.innerHTML).not.toContain('Viewer Secret Bob');
    expect(container.innerHTML).not.toContain('secret-watcher-1');
    expect(container.innerHTML).not.toContain('secret-watcher-2');
    // Member still sees shared screen
    expect(container.innerHTML).toContain('CONFIDENTIAL_SCREEN_PAYLOAD');

    // Role changes -> watch: receive-only, zero watcher names, zero preview lock, zero screen content, zero publish/recap controls
    rerender(
      <RoomCallView
        {...makeProps({
          role: 'watch',
          callbacks,
          call: { status: 'connected', inCallCount: 4, audioPlaybackBlocked: true },
          watch: {
            count: 2,
            watchers: secretWatchers,
            previewLocked: false,
            previewPending: false,
          },
          sharedScreen: secretScreen,
          cameraPreview: {
            status: 'open',
            previewNode: <div>LEAKED_CAMERA_PREVIEW</div>,
          },
        })}
      />,
    );

    const fullHtml = document.body.innerHTML;
    expect(fullHtml).not.toContain('Viewer Secret Alice');
    expect(fullHtml).not.toContain('Viewer Secret Bob');
    expect(fullHtml).not.toContain('secret-watcher-1');
    expect(fullHtml).not.toContain('Confidential Exam Key');
    expect(fullHtml).not.toContain('CONFIDENTIAL_SCREEN_PAYLOAD');
    expect(fullHtml).not.toContain('LEAKED_CAMERA_PREVIEW');

    expect(screen.queryByRole('switch', { name: /Preview lock/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mic/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cam/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Share screen/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Stop sharing/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recap/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Publish/i })).not.toBeInTheDocument();

    // Receive-only controls remain usable for Watch
    expect(screen.getByRole('button', { name: /Play audio/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Leave call/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Leave room$/i })).toBeInTheDocument();
  });

  it('enforces Watch receive-only and no screen content on phone layout with long names', () => {
    const { container } = render(
      <RoomCallView
        {...makeProps({
          layout: 'phone',
          role: 'watch',
          participants: SAMPLE_LONG_NAME_PARTICIPANTS,
          watch: {
            count: 3,
            watchers: SAMPLE_WATCHERS,
            previewLocked: false,
          },
          sharedScreen: {
            presenterId: 'u-long-1',
            presenterName: 'Alexandria',
            label: 'Private Whiteboard',
            contentNode: <div>HIDDEN_PHONE_SCREEN</div>,
          },
        })}
      />,
    );

    expect(container.innerHTML).not.toContain('HIDDEN_PHONE_SCREEN');
    expect(container.innerHTML).not.toContain('Private Whiteboard');
    expect(container.innerHTML).not.toContain('w-an');
    expect(screen.queryByRole('button', { name: /Mic/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cam/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Share screen/i })).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="call-video-tile"]')).toHaveLength(2);
    expect(screen.getByRole('button', { name: /More people/i })).toBeInTheDocument();
  });
});

describe('Spec 087A Source purity (no runtime dependencies, providers, preview imports, or sample data)', () => {
  it('keeps frontend/src/features/room/components/call/ free of forbidden APIs and sample data', () => {
    const callDir = path.resolve(__dirname, '../../src/features/room/components/call');
    const files = fs
      .readdirSync(callDir)
      .filter((name) => /\.(ts|tsx)$/.test(name))
      .sort();

    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns: Array<[string, RegExp]> = [
      ['mediaDevices', /\bmediaDevices\b|\bgetUserMedia\b|\bgetDisplayMedia\b/],
      ['livekit', /livekit-client/],
      ['socket', /socket\.io-client|lib\/socket/],
      ['webrtc', /\bRTCPeerConnection\b|useWebRtc|useLocalMedia/],
      ['room-provider', /RoomProvider|\buseRoom\b|\buseIsOlderTab\b/],
      ['query-http-services', /@tanstack\/react-query|lib\/http|\/services\//],
      ['preview-import', /docs\/design\/r3\/preview/],
      ['threejs-runtime', /from\s+['"]three['"]|WebGLRenderer/],
      ['sample-data', /English Club|24:38|['"`]Minh['"`]|['"`]Linh['"`]|['"`]Mai['"`]/],
      ['removed-focus-ring', /\bfocus:outline-none\b|\boutline-none\b/],
    ];

    const hits: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(path.join(callDir, file), 'utf8');
      for (const [label, regex] of forbiddenPatterns) {
        if (regex.test(content)) {
          hits.push(`${file} matched ${label}`);
        }
      }
    }

    expect(hits).toEqual([]);
  });
});
