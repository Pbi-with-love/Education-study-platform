import { act, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  const { createFakeLiveKitAdapter } = await import('../helpers/fake-livekit');
  return { ...actual, createLiveKitRoomAdapter: createFakeLiveKitAdapter };
});

import { setAccessToken } from '../../src/lib/http';
import { answerJoin, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

describe('Spec 087 per-source device permission feedback', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    stub = installAppStub();
    media = mockMedia({ hold: true });
    user = userEvent.setup();
  });

  afterEach(() => {
    media.restore();
    setAccessToken(null);
    stub.restore();
  });

  async function enterAndJoinVideo(grantId: string) {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      participants: [
        { ...fixtureSelfLiveParticipant, role: 'host' },
        { ...fixtureOtherLiveParticipant, role: 'member' },
      ],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-dev-fb-tok',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId,
          mediaEpoch: 1,
          screen: {
            url: 'ws://127.0.0.1:7880',
            token: 'lk-dev-fb-screen-tok',
          },
        },
      });
    });
    await screen.findByRole('button', { name: /^Leave call$/i });
  }

  it('shows single accessible camera permission denial feedback and preserves normal preview cancel', async () => {
    await enterAndJoinVideo('44444444-4444-4444-8444-444444444401');

    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(1));

    await act(async () => {
      media.pending[0].deny('NotAllowedError');
    });

    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(/camera permission denied/i);
    expect(media.getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /^Cam off$/i })).toBeInTheDocument();

    // Retry camera preview, grant, and cancel normally -> stale denial clears and no error returns
    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(2));
    await act(async () => {
      media.pending[1].grant();
    });
    await user.click(await screen.findByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('shows single accessible screen sharing permission denial feedback when getDisplayMedia is refused', async () => {
    const getDisplayMedia = vi.fn().mockRejectedValue(
      Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
    );
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      configurable: true,
      value: getDisplayMedia,
    });

    await enterAndJoinVideo('44444444-4444-4444-8444-444444444402');

    await user.click(screen.getByRole('button', { name: /^Share screen$/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(/screen sharing permission denied/i);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /^Share screen$/i })).toBeEnabled();
  });

  it('clears stale microphone denial feedback after a successful retry', async () => {
    await enterAndJoinVideo('44444444-4444-4444-8444-444444444403');

    await user.click(screen.getByRole('button', { name: /^Mic off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(1));
    await act(async () => {
      media.pending[0].deny('NotAllowedError');
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/microphone permission denied/i);

    // Retry mic and grant -> alert clears and Mic on activates
    await user.click(screen.getByRole('button', { name: /^Mic off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(2));
    await act(async () => {
      media.pending[1].grant();
    });
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:source', { ok: true, data: { status: 'active', revision: 1 } });
    });

    expect(await screen.findByRole('button', { name: /^Mic on$/i })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('clears stale device denial feedback when leaving the call', async () => {
    await enterAndJoinVideo('44444444-4444-4444-8444-444444444404');

    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(1));
    await act(async () => {
      media.pending[0].deny('NotAllowedError');
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/camera permission denied/i);

    await user.click(screen.getByRole('button', { name: /^Leave call$/i }));
    expect(await screen.findByRole('button', { name: /^Join video$/i })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders only one call-level error alert without duplicates when media:join fails', async () => {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: false,
        code: 'MEDIA_UNAVAILABLE',
        message: 'Video service unavailable.',
      });
    });

    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(/temporarily unavailable/i);
  });
});
