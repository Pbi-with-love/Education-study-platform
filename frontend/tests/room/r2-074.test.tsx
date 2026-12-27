import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { RoomPreview } from '../../src/features/room/components/RoomPreview';
import { setAccessToken } from '../../src/lib/http';
import { clearPreferences, getPreference, setPreference } from '../../src/lib/preferences';
import { answerJoin, installAppStub, renderAt, ROOM_PATH, sent } from '../helpers/app';
import { fixturePreview } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const QUIET_BUTTON = 'Join with camera & mic off';
const QUIET_PENDING = 'Joining quietly...';

function renderPreview(overrides: Partial<React.ComponentProps<typeof RoomPreview>> = {}) {
  const props: React.ComponentProps<typeof RoomPreview> = {
    data: fixturePreview(),
    dataUpdatedAt: Date.now(),
    failure: null,
    isJoining: false,
    errorMessage: '',
    onRetry: vi.fn(),
    onJoin: vi.fn(),
    onWatch: vi.fn(),
    onBackToRooms: vi.fn(),
    ...overrides,
  };
  return { ...render(<RoomPreview {...props} />), props };
}

describe('Spec 074: RoomPreview quiet member entry (unit)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearPreferences();
  });

  afterEach(() => {
    window.localStorage.clear();
    clearPreferences();
  });

  it('avoids duplicate actions when both camera and microphone are off', () => {
    renderPreview();

    expect(screen.getByRole('switch', { name: 'Camera' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Microphone' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Watch silently' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: QUIET_BUTTON })).not.toBeInTheDocument();
  });

  it('shows quiet member action and explanation when camera or mic is selected, and calls onJoin(roomId, false, false) once without changing preferences', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);
    setPreference('microphone', true);

    const { props } = renderPreview();

    const quietBtn = screen.getByRole('button', { name: QUIET_BUTTON });
    expect(quietBtn).toBeInTheDocument();
    expect(quietBtn).toHaveAttribute('data-variant', 'soft');
    expect(screen.getByRole('button', { name: 'Join room' })).toHaveAttribute('data-variant', 'default');
    expect(screen.getByRole('button', { name: 'Watch silently' })).toHaveAttribute('data-variant', 'secondary');

    // Explains visible membership and unchanged saved preferences, distinct from Watch silently
    expect(screen.getByText(/visible member/i)).toBeInTheDocument();
    expect(screen.getByText(/without changing your saved camera and mic settings/i)).toBeInTheDocument();
    expect(screen.getByText(/The room sees that someone is watching, but not who/i)).toBeInTheDocument();

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    await user.click(quietBtn);

    expect(props.onJoin).toHaveBeenCalledTimes(1);
    expect(props.onJoin).toHaveBeenCalledWith('room-1', false, false);
    expect(props.onWatch).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(getPreference('camera', false)).toBe(true);
    expect(getPreference('microphone', false)).toBe(true);
    expect(screen.getByRole('switch', { name: 'Camera' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Microphone' })).toBeChecked();

    setItemSpy.mockRestore();
  });

  it('shows and hides the quiet action dynamically as switches are toggled, and preserves ordinary Join room', async () => {
    const user = userEvent.setup();
    const { props } = renderPreview();

    expect(screen.queryByRole('button', { name: QUIET_BUTTON })).not.toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Microphone' }));
    expect(getPreference('microphone', false)).toBe(true);
    expect(screen.getByRole('button', { name: QUIET_BUTTON })).toBeInTheDocument();

    // Ordinary Join room still uses the selected switch values
    await user.click(screen.getByRole('button', { name: 'Join room' }));
    expect(props.onJoin).toHaveBeenCalledWith('room-1', false, true);

    await user.click(screen.getByRole('switch', { name: 'Microphone' }));
    expect(getPreference('microphone', true)).toBe(false);
    expect(screen.queryByRole('button', { name: QUIET_BUTTON })).not.toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Camera' }));
    expect(screen.getByRole('button', { name: QUIET_BUTTON })).toBeInTheDocument();
  });

  it('respects join.allowed, refusal messages, and logged-visit admin restrictions', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);

    const { props } = renderPreview({
      data: fixturePreview({
        join: { allowed: false, code: 'ROOM_FULL' },
        silent: { allowed: true, code: null },
      }),
      isLoggedVisit: true,
    });

    const quietBtn = screen.getByRole('button', { name: QUIET_BUTTON });
    expect(quietBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Watch silently' })).toBeEnabled();

    const refusal = screen.getByText('This room is full. You can still watch silently.');
    expect(refusal).toBeInTheDocument();
    expect(quietBtn.getAttribute('aria-describedby')).toContain('join-refusal');

    await user.click(quietBtn);
    expect(props.onJoin).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Watch silently' }));
    expect(props.onWatch).toHaveBeenCalledTimes(1);
    expect(props.onWatch).toHaveBeenCalledWith('room-1');
  });

  it('prevents repeat submits while joining, indicates which action is pending, and recovers on failure', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);

    const onJoin = vi.fn();
    const onWatch = vi.fn();
    const baseProps: React.ComponentProps<typeof RoomPreview> = {
      data: fixturePreview(),
      dataUpdatedAt: Date.now(),
      failure: null,
      isJoining: false,
      errorMessage: '',
      onRetry: vi.fn(),
      onJoin,
      onWatch,
      onBackToRooms: vi.fn(),
    };

    const { rerender } = render(<RoomPreview {...baseProps} />);

    await user.click(screen.getByRole('button', { name: QUIET_BUTTON }));
    expect(onJoin).toHaveBeenCalledTimes(1);

    // While joining, quiet button shows its pending label and all entry buttons are disabled
    rerender(<RoomPreview {...baseProps} isJoining={true} />);

    const pendingBtn = screen.getByRole('button', { name: QUIET_PENDING });
    expect(pendingBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Watch silently' })).toBeDisabled();

    await user.click(pendingBtn);
    expect(onJoin).toHaveBeenCalledTimes(1);

    // Failure recovery: error alert shown, buttons re-enabled and retryable
    rerender(<RoomPreview {...baseProps} isJoining={false} errorMessage="Could not join room." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not join room.');
    const recoveredBtn = screen.getByRole('button', { name: QUIET_BUTTON });
    expect(recoveredBtn).toBeEnabled();

    await user.click(recoveredBtn);
    expect(onJoin).toHaveBeenCalledTimes(2);
    expect(onJoin).toHaveBeenLastCalledWith('room-1', false, false);
  });

  it('uses current room data after a preview refresh', async () => {
    const user = userEvent.setup();
    setPreference('microphone', true);

    const onJoin = vi.fn();
    const baseProps: React.ComponentProps<typeof RoomPreview> = {
      data: fixturePreview({ roomId: 'room-old' }),
      dataUpdatedAt: Date.now(),
      failure: null,
      isJoining: false,
      errorMessage: '',
      onRetry: vi.fn(),
      onJoin,
      onWatch: vi.fn(),
      onBackToRooms: vi.fn(),
    };

    const { rerender } = render(<RoomPreview {...baseProps} />);
    rerender(
      <RoomPreview
        {...baseProps}
        data={fixturePreview({ roomId: 'room-refreshed', preview: { title: 'Refreshed Room' } })}
        dataUpdatedAt={Date.now() + 5_000}
      />,
    );

    await user.click(screen.getByRole('button', { name: QUIET_BUTTON }));
    expect(onJoin).toHaveBeenCalledTimes(1);
    expect(onJoin).toHaveBeenCalledWith('room-refreshed', false, false);
  });

  it('supports keyboard navigation and activation in predictable order', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);
    const { props } = renderPreview();

    const camSwitch = screen.getByRole('switch', { name: 'Camera' });
    const micSwitch = screen.getByRole('switch', { name: 'Microphone' });
    const joinBtn = screen.getByRole('button', { name: 'Join room' });
    const quietBtn = screen.getByRole('button', { name: QUIET_BUTTON });
    const watchBtn = screen.getByRole('button', { name: 'Watch silently' });
    const backBtn = screen.getByRole('button', { name: 'Back to rooms' });

    camSwitch.focus();
    expect(camSwitch).toHaveFocus();
    await user.tab();
    expect(micSwitch).toHaveFocus();
    await user.tab();
    expect(joinBtn).toHaveFocus();
    await user.tab();
    expect(quietBtn).toHaveFocus();
    await user.tab();
    expect(watchBtn).toHaveFocus();
    await user.tab();
    expect(backBtn).toHaveFocus();

    quietBtn.focus();
    await user.keyboard('{Enter}');
    expect(props.onJoin).toHaveBeenCalledTimes(1);
    expect(props.onJoin).toHaveBeenCalledWith('room-1', false, false);
  });
});

describe('Spec 074: quiet entry end-to-end app integration', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    clearPreferences();
    media = mockMedia();
    stub = installAppStub();
  });

  afterEach(() => {
    media.restore();
    window.localStorage.clear();
    clearPreferences();
    setAccessToken(null);
    stub.restore();
  });

  it('joins as visible member with no device acquisition, preserves invite code and saved preferences', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);
    setPreference('microphone', true);

    stub.setRoute('GET', '/api/rooms/dsa-graph-sprint/preview?inviteCode=secret-code-74', {
      status: 200,
      body: fixturePreview({ preview: { visibility: 'private' } }),
    });

    renderAt(`${ROOM_PATH}?invite=secret-code-74`);

    const quietBtn = await screen.findByRole('button', { name: QUIET_BUTTON });
    await user.click(quietBtn);

    await answerJoin(fakeSocket, { isLurker: false });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    // Joined as participating member (not silent), invite code preserved
    const joinCalls = stub.calls.filter(
      (c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join',
    );
    expect(joinCalls).toHaveLength(1);
    const joinBody = JSON.parse(String(joinCalls[0]?.body ?? '{}')) as Record<string, unknown>;
    expect(joinBody).toEqual(expect.objectContaining({ inviteCode: 'secret-code-74' }));
    expect(joinBody.silent).not.toBe(true);

    // Socket room:join sent with lurk: false and both media flags off
    const socketJoins = sent(fakeSocket, 'room:join');
    expect(socketJoins).toHaveLength(1);
    expect(socketJoins[0]).toEqual(
      expect.objectContaining({
        roomId: 'room-1',
        lurk: false,
        mediaState: expect.objectContaining({ isCameraOn: false, isMicOn: false }),
      }),
    );

    // No device acquisition occurred
    expect(media.getUserMedia).not.toHaveBeenCalled();

    // Saved preferences remain unchanged
    expect(getPreference('camera', false)).toBe(true);
    expect(getPreference('microphone', false)).toBe(true);
  });

  it('recovers after a failed quiet join so the learner can retry', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);
    setPreference('microphone', true);

    stub.setRoute(
      'POST',
      '/api/rooms/room-1/join',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Something went wrong.' } },
      {
        status: 200,
        body: {
          ok: true,
          room: {
            id: 'room-1',
            title: 'DSA - Graph Sprint',
            slug: 'dsa-graph-sprint',
            roomType: 'focus',
            visibility: 'public',
            status: 'active',
          },
          sessionId: 'session-1',
          messages: [],
        },
      },
    );

    renderAt(ROOM_PATH);
    await user.click(await screen.findByRole('button', { name: QUIET_BUTTON }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(media.getUserMedia).not.toHaveBeenCalled();

    // Retry quiet join
    const retryBtn = screen.getByRole('button', { name: QUIET_BUTTON });
    expect(retryBtn).toBeEnabled();
    await user.click(retryBtn);

    await answerJoin(fakeSocket, { isLurker: false });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(getPreference('camera', false)).toBe(true);
    expect(getPreference('microphone', false)).toBe(true);
  });

  it('normal Join room still requests selected devices and Watch silently enters as viewer', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);
    setPreference('microphone', false);

    renderAt(ROOM_PATH);
    await user.click(await screen.findByRole('button', { name: 'Join room' }));
    await answerJoin(fakeSocket, { isLurker: false });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await waitFor(() => expect(media.getUserMedia).toHaveBeenCalledTimes(1));
    expect(media.getUserMedia).toHaveBeenCalledWith({ video: true, audio: false });

    // Leave and return to preview via URL to verify Watch silently
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await waitFor(() => expect(window.location.pathname).toMatch(/\/sessions\/session-1\/summary/));

    act(() => {
      window.history.pushState(null, '', ROOM_PATH);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    await user.click(await screen.findByRole('button', { name: 'Watch silently' }));
    await answerJoin(fakeSocket, { isLurker: true });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    const joinCalls = stub.calls.filter(
      (c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join',
    );
    const lastJoinBody = JSON.parse(
      String(joinCalls[joinCalls.length - 1]?.body ?? '{}'),
    ) as Record<string, unknown>;
    expect(lastJoinBody).toEqual(expect.objectContaining({ silent: true }));
  });
});
