import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HallOverlay, type HallOverlayProps } from '../../src/features/hall-overlay';
import { HallOverlayHarness } from '../fixtures/088C/HallOverlayHarness';
import { resolveScenarioPreset, SYNTHETIC_TABLES } from '../fixtures/088C/sampleData';

const roomId = 'room-kanji-day';
const preset = resolveScenarioPreset('seated', roomId, SYNTHETIC_TABLES);

function overlayProps(overrides: Partial<HallOverlayProps> = {}): HallOverlayProps {
  return {
    ...preset,
    view: 'hall',
    layout: 'desktop',
    sceneSlot: null,
    selectedRoomId: roomId,
    tables: SYNTHETIC_TABLES,
    friends: [],
    currentSession: null,
    myTableVisibility: 'public',
    selfLabel: 'An',
    onSelect: vi.fn(),
    onPreview: vi.fn(),
    onSit: vi.fn(),
    onWatch: vi.fn(),
    onEditAvatar: vi.fn(),
    onViewChange: vi.fn(),
    onPanelChange: vi.fn(),
    onQuickStudy: vi.fn(),
    onRecenter: vi.fn(),
    onTurnCamera: vi.fn(),
    onNavigate: vi.fn(),
    onOpenFriendProfile: vi.fn(),
    onFindStudyBuddies: vi.fn(),
    onOtherTables: vi.fn(),
    onRetryTables: vi.fn(),
    onRetryFriends: vi.fn(),
    onRetryPreview: vi.fn(),
    onLeaveCurrentTable: vi.fn(),
    onMyTableVisibilityChange: vi.fn(),
    onReducedMotionChange: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('088C review regressions', () => {
  it.each([
    { layout: 'desktop', name: 'Preview' },
    { layout: 'phone', name: 'Preview' },
    { layout: 'phone', name: 'View' },
  ] as const)('returns focus to $name after closing its $layout hall panel', async ({ layout, name }) => {
    const user = userEvent.setup();
    render(<HallOverlay {...overlayProps({ layout })} />);

    await user.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
    expect(screen.getByRole('searchbox')).toHaveAttribute('aria-expanded', 'false');
  });

  it.each(['desktop', 'phone'] as const)('dismisses %s results from a focused scope button', async (layout) => {
    const user = userEvent.setup();
    render(<HallOverlay {...overlayProps({ layout })} />);
    const search = screen.getByRole('searchbox');

    await user.click(search);
    const scope = within(screen.getByRole('group', { name: 'Search scope' }));
    const scopeButton = scope.getByRole('button', { name: 'Friends' });
    await user.click(scopeButton);
    expect(scopeButton).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(search).toHaveFocus();
    expect(search).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('group', { name: 'Search scope' })).not.toBeInTheDocument();

    await user.type(search, 'Minh', { skipClick: true });
    expect(search).toHaveAttribute('aria-expanded', 'true');
  });

  it('disables the sheet animation when the fixture requests reduced motion', () => {
    window.history.replaceState(null, '', '?clean=1&reduced=1&panel=preview');
    render(<HallOverlayHarness />);

    const dialog = screen.getByRole('dialog');
    expect(dialog.style.animation).toBe('none');
    expect(dialog.style.transition).toBe('none');
  });

  it('makes the fixture camera turn immediately with reduced motion', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '?clean=1&reduced=1&panel=view');
    const { container } = render(<HallOverlayHarness />);
    const backdrop = container.querySelector('svg[viewBox="0 0 1440 900"]');

    await user.click(screen.getByRole('button', { name: 'Turn right' }));

    expect(backdrop).toHaveStyle({ transform: 'translateX(3.75%)', transition: 'none' });
  });

  it.each([
    { role: 'seated', action: 'Watch silently', callback: 'onWatch' },
    { role: 'watching', action: 'Sit down', callback: 'onSit' },
  ] as const)('requires confirmed Leave before a $role visitor can choose $action in List', async ({ role, action, callback }) => {
    const user = userEvent.setup();
    const props = overlayProps({
      view: 'list',
      currentSession: { roomId, roomTitle: 'Kanji a Day', role },
    });
    const { rerender } = render(<HallOverlay {...props} />);

    await user.click(screen.getByRole('button', { name: 'Preview Kanji a Day' }));
    const dialog = within(screen.getByRole('dialog'));
    const actionButton = dialog.getByRole('button', { name: action });
    expect(actionButton).toBeDisabled();

    await user.click(dialog.getByRole('button', { name: 'Leave Kanji a Day' }));
    expect(props.onLeaveCurrentTable).toHaveBeenCalledOnce();
    expect(props.onLeaveCurrentTable).toHaveBeenCalledWith(roomId);
    expect(actionButton).toBeDisabled();
    expect(props[callback]).not.toHaveBeenCalled();

    rerender(<HallOverlay {...props} currentSession={null} />);
    expect(actionButton).toBeEnabled();
    await user.click(actionButton);
    expect(props[callback]).toHaveBeenCalledWith(roomId);
  });
});
