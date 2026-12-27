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
import { answerJoin, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { fixtureJoinResponse, fixturePreview } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const QUIET_BUTTON = 'Join with camera & mic off';
const QUIET_PENDING = 'Joining quietly...';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('Spec 074: lock device switches while joining (unit)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearPreferences();
  });

  afterEach(() => {
    window.localStorage.clear();
    clearPreferences();
  });

  it('disables both switches while isJoining, keeps Joining quietly visible, blocks preference writes and repeat submits, and recovers on failure', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);
    setPreference('microphone', false);

    const onJoin = vi.fn();
    const baseProps: React.ComponentProps<typeof RoomPreview> = {
      data: fixturePreview(),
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

    const camSwitch = screen.getByRole('switch', { name: 'Camera' });
    const micSwitch = screen.getByRole('switch', { name: 'Microphone' });
    expect(camSwitch).toBeChecked();
    expect(camSwitch).toBeEnabled();
    expect(micSwitch).not.toBeChecked();
    expect(micSwitch).toBeEnabled();

    await user.click(screen.getByRole('button', { name: QUIET_BUTTON }));
    expect(onJoin).toHaveBeenCalledTimes(1);
    expect(onJoin).toHaveBeenCalledWith('room-1', false, false);

    // Transition into pending join state
    rerender(<RoomPreview {...baseProps} isJoining={true} />);

    const pendingBtn = screen.getByRole('button', { name: QUIET_PENDING });
    expect(pendingBtn).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Camera' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Microphone' })).toBeDisabled();

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    await user.click(screen.getByRole('switch', { name: 'Camera' }));
    await user.click(screen.getByRole('switch', { name: 'Microphone' }));
    await user.click(pendingBtn);

    // Pending label stays visible, switches stay unchanged, no preference writes, no repeat submit
    expect(screen.getByRole('button', { name: QUIET_PENDING })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Camera' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Microphone' })).not.toBeChecked();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(getPreference('camera', false)).toBe(true);
    expect(getPreference('microphone', true)).toBe(false);
    expect(onJoin).toHaveBeenCalledTimes(1);
    setItemSpy.mockRestore();

    // Recovery after failure re-enables switches and actions
    rerender(<RoomPreview {...baseProps} isJoining={false} errorMessage="Join failed." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Join failed.');
    expect(screen.getByRole('switch', { name: 'Camera' })).toBeEnabled();
    expect(screen.getByRole('switch', { name: 'Microphone' })).toBeEnabled();
    expect(screen.getByRole('button', { name: QUIET_BUTTON })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeEnabled();
  });

  it('keeps both switches disabled when join.allowed is false even after isJoining returns false', () => {
    setPreference('camera', true);
    setPreference('microphone', false);

    render(
      <RoomPreview
        data={fixturePreview({ join: { allowed: false, code: 'ROOM_FULL' } })}
        dataUpdatedAt={Date.now()}
        failure={null}
        isJoining={false}
        errorMessage=""
        onRetry={vi.fn()}
        onJoin={vi.fn()}
        onWatch={vi.fn()}
        onBackToRooms={vi.fn()}
      />,
    );

    expect(screen.getByRole('switch', { name: 'Camera' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Microphone' })).toBeDisabled();
    expect(screen.getByRole('button', { name: QUIET_BUTTON })).toBeDisabled();
  });
});

describe('Spec 074: held join POST locks device switches until resolved or failed (integration)', () => {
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

  it('locks switches while join POST is held open with only camera selected, recovers on failure, and succeeds on retry', async () => {
    const user = userEvent.setup();
    setPreference('camera', true);
    setPreference('microphone', false);

    const firstJoinGate = deferred<{ status: number; body: unknown }>();
    stub.setRoute(
      'POST',
      '/api/rooms/room-1/join',
      () => firstJoinGate.promise,
      { status: 200, body: fixtureJoinResponse },
    );

    renderAt(ROOM_PATH);

    const quietBtn = await screen.findByRole('button', { name: QUIET_BUTTON });
    await user.click(quietBtn);

    const pendingBtn = await screen.findByRole('button', { name: QUIET_PENDING });
    expect(pendingBtn).toBeDisabled();

    const camSwitch = screen.getByRole('switch', { name: 'Camera' });
    const micSwitch = screen.getByRole('switch', { name: 'Microphone' });
    expect(camSwitch).toBeDisabled();
    expect(micSwitch).toBeDisabled();

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    await user.click(camSwitch);
    await user.click(micSwitch);
    await user.click(pendingBtn);

    expect(screen.getByRole('button', { name: QUIET_PENDING })).toBeInTheDocument();
    expect(camSwitch).toBeChecked();
    expect(micSwitch).not.toBeChecked();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(
      stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join'),
    ).toHaveLength(1);
    setItemSpy.mockRestore();

    // Fail first held POST -> controls recover
    await act(async () => {
      firstJoinGate.resolve({
        status: 500,
        body: { ok: false, code: 'INTERNAL', message: 'Something went wrong.' },
      });
    });

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Camera' })).toBeEnabled());
    expect(screen.getByRole('switch', { name: 'Microphone' })).toBeEnabled();
    expect(screen.getByRole('button', { name: QUIET_BUTTON })).toBeEnabled();

    // Retry succeeds with no device acquisition and preferences unchanged
    await user.click(screen.getByRole('button', { name: QUIET_BUTTON }));
    await answerJoin(fakeSocket, { isLurker: false });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(getPreference('camera', false)).toBe(true);
    expect(getPreference('microphone', true)).toBe(false);
  });
});
