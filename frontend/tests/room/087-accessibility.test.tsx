import React, { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RoomCallView } from '../../src/features/room/components/call/RoomCallView';
import type {
  CallTileParticipant,
  RoomCallViewProps,
} from '../../src/features/room/components/call/types';
import { RoomPreview } from '../../src/features/room/components/RoomPreview';

const THREE_PARTICIPANTS: readonly CallTileParticipant[] = [
  { userId: 'u1', displayName: 'Alex Rivera', isSelf: true, isMicOn: false, isCameraOn: false },
  { userId: 'u2', displayName: 'Maya Chen', isMicOn: true, isCameraOn: false },
  { userId: 'u3', displayName: 'Sam Patel', isMicOn: false, isCameraOn: false },
];

function makeCallViewProps(overrides: Partial<RoomCallViewProps> = {}): RoomCallViewProps {
  return {
    role: 'member',
    room: { title: 'DSA - Graph Sprint', onlineCount: 3, maxCapacity: 8 },
    timer: {
      formattedTime: '24:10',
      cycleLabel: 'Focus',
      phaseLabel: 'Problem',
      kind: 'focus',
      paused: false,
      progress: 0.4,
    },
    call: { status: 'idle', inCallCount: 2 },
    media: { isMicOn: false, isCameraOn: false, isScreenSharing: false },
    participants: THREE_PARTICIPANTS,
    watch: { count: 0 },
    studyArea: <div data-testid="study-area">Study area</div>,
    callbacks: {},
    ...overrides,
  };
}

const DesktopFoldHarness: React.FC = () => {
  const [folded, setFolded] = useState(false);
  return (
    <RoomCallView
      {...makeCallViewProps({
        layout: 'desktop',
        isCallColumnFolded: folded,
        callbacks: { onFoldChange: setFolded },
      })}
    />
  );
};

describe('Spec 087 accessibility regressions', () => {
  it('transfers keyboard focus between Fold call panel and Expand call panel replacement buttons', async () => {
    const user = userEvent.setup();
    render(<DesktopFoldHarness />);

    const foldButton = screen.getByRole('button', { name: 'Fold call panel' });
    foldButton.focus();
    expect(foldButton).toHaveFocus();

    await user.keyboard('{Enter}');
    const expandButton = await screen.findByRole('button', { name: 'Expand call panel' });
    await waitFor(() => {
      expect(expandButton).toHaveFocus();
    });

    await user.keyboard('{Enter}');
    const restoredFoldButton = await screen.findByRole('button', { name: 'Fold call panel' });
    await waitFor(() => {
      expect(restoredFoldButton).toHaveFocus();
    });
  });

  it('returns focus to the More people opener button when the phone sheet closes via Escape or Close button', async () => {
    const user = userEvent.setup();
    render(<RoomCallView {...makeCallViewProps({ layout: 'phone' })} />);

    const morePeopleButton = screen.getByRole('button', { name: 'More people' });
    morePeopleButton.focus();
    expect(morePeopleButton).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'People in call' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'People in call' })).not.toBeInTheDocument();
      expect(morePeopleButton).toHaveFocus();
    });

    await user.click(morePeopleButton);
    expect(await screen.findByRole('dialog', { name: 'People in call' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'People in call' })).not.toBeInTheDocument();
      expect(morePeopleButton).toHaveFocus();
    });
  });

  it('keeps disabled phone and desktop call control labels readable instead of dimming them with 50% opacity', () => {
    const { rerender } = render(
      <RoomCallView
        {...makeCallViewProps({
          layout: 'phone',
          call: { status: 'idle', inCallCount: 0 },
          disabledControls: { plan: true, chat: true, more: true },
        })}
      />,
    );

    for (const label of ['Mic off', 'Cam off', 'Plan', 'Chat', 'More']) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn).toBeDisabled();
      expect(btn.className).not.toContain('disabled:opacity-50');
    }

    rerender(
      <RoomCallView
        {...makeCallViewProps({
          layout: 'desktop',
          call: { status: 'idle', inCallCount: 0 },
          disabledControls: { plan: true, chat: true, more: true },
        })}
      />,
    );

    for (const label of ['Mic off', 'Cam off']) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn).toBeDisabled();
      expect(btn.className).toContain('disabled:opacity-100');
    }
  });

  it('honors prefers-reduced-motion on the RoomPreview loading spinner', () => {
    render(
      <RoomPreview
        data={undefined}
        dataUpdatedAt={0}
        failure={null}
        isJoining={false}
        errorMessage=""
        onRetry={vi.fn()}
        onJoin={vi.fn()}
        onWatch={vi.fn()}
        onBackToRooms={vi.fn()}
      />,
    );

    const loadingLabel = screen.getByText('Loading room...');
    const spinner = loadingLabel.parentElement?.querySelector('svg');
    expect(spinner).not.toBeNull();
    const className = spinner?.getAttribute('class') ?? '';
    const honorsReducedMotion =
      className.includes('motion-reduce:animate-none') ||
      className.includes('motion-safe:animate-spin');
    expect(honorsReducedMotion).toBe(true);
  });
});
