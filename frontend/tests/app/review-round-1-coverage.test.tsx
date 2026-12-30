import { act, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));
vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  const { createFakeLiveKitAdapter } = await import('../helpers/fake-livekit');
  return { ...actual, createLiveKitRoomAdapter: createFakeLiveKitAdapter };
});

import { createRoomConnection } from '../../src/features/room/state/roomConnection';
import type { RoomAction } from '../../src/features/room/state/roomReducer';
import { setAccessToken } from '../../src/lib/http';
import Dashboard from '../../src/pages/Dashboard';
import Profile from '../../src/pages/Profile';
import { enterRoom, installAppStub, renderAt } from '../helpers/app';
import {
  fixtureOnboardingPending,
  fixtureOnboardingWithTopics,
  fixtureOtherUser,
  fixtureSkillTree,
  fixtureSnapshot,
  fixtureTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

function mockResolvedTimeZone(tz: string) {
  const original = Intl.DateTimeFormat;
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((...args) => {
    const instance = new original(...args);
    vi.spyOn(instance, 'resolvedOptions').mockReturnValue({
      ...instance.resolvedOptions(),
      timeZone: tz,
    });
    return instance;
  });
}

describe('Spec 030 review round 1: missing coverage tests', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  it('C1: Dashboard still renders metrics and topics when the profile query fails', async () => {
    stub.setRoute('GET', '/api/users/profile', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Profile failed' },
    });

    render(<Dashboard currentUser={fixtureUser} />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(screen.getByText(/Welcome back, Alex Rivera/)).toBeInTheDocument();
    expect(await screen.findByText('6 h')).toBeInTheDocument();
    expect(await screen.findByText('Algorithms')).toBeInTheDocument();
    expect(screen.queryByText('Could not load this.')).not.toBeInTheDocument();
  });

  it('C2: Try again repairs skills, achievements, and feed individually on Profile', async () => {
    const user = userEvent.setup();

    // Skills fails alone -> Try again repairs
    stub.setRoute('GET', '/api/users/skill-tree', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Skills failed' },
    });
    const first = render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    stub.setRoute('GET', '/api/users/skill-tree', { status: 200, body: fixtureSkillTree });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Algorithms')).toBeInTheDocument();
    first.unmount();

    // Achievements fails alone -> Try again repairs
    stub.setRoute('GET', '/api/users/achievements', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Achievements failed' },
    });
    const second = render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    stub.setRoute('GET', '/api/users/achievements', { status: 200, body: fixtureUserAchievements });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('First Room')).toBeInTheDocument();
    second.unmount();

    // Feed fails alone -> Try again repairs
    stub.setRoute('GET', '/api/users/feed', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Feed failed' },
    });
    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    stub.setRoute('GET', '/api/users/feed', { status: 200, body: fixtureUserFeed });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Joined DSA - Graph Sprint')).toBeInTheDocument();
  });

  it('C3: Onboarding shows LoadFailed + Skip when topics fail, and Try again loads them', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/onboarding', { status: 200, body: fixtureOnboardingPending });
    stub.setRoute('GET', '/api/topics', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Topics failed' },
    });

    renderAt('/onboarding');
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeInTheDocument();

    stub.setRoute('GET', '/api/topics', { status: 200, body: fixtureTopics });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Algorithms' })).toBeInTheDocument();
  });

  it('C4: Onboarding sends timeZone on save', async () => {
    const user = userEvent.setup();
    mockResolvedTimeZone('Asia/Ho_Chi_Minh');
    stub.setRoute('GET', '/api/users/onboarding', { status: 200, body: fixtureOnboardingPending });
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 200,
      body: {
        ok: true,
        onboarding: {
          ...fixtureOnboardingWithTopics.onboarding,
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      },
    });

    renderAt('/onboarding');
    await user.click(await screen.findByRole('button', { name: 'Algorithms' }));
    await user.click(screen.getByRole('radio', { name: /Beginner/i }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('heading', { name: 'Study rooms' })).toBeInTheDocument();
    const saveCall = stub.calls.find((c) => c.method === 'PUT' && c.path === '/api/users/onboarding');
    expect(saveCall?.jsonBody).toMatchObject({ timeZone: 'Asia/Ho_Chi_Minh' });
  });

  it('C5: Onboarding handles successful Skip and sends timeZone', async () => {
    const user = userEvent.setup();
    mockResolvedTimeZone('Asia/Ho_Chi_Minh');
    stub.setRoute('GET', '/api/users/onboarding', { status: 200, body: fixtureOnboardingPending });
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 200,
      body: {
        ok: true,
        onboarding: {
          ...fixtureOnboardingPending.onboarding,
          done: true,
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      },
    });

    renderAt('/onboarding');
    await screen.findByRole('button', { name: 'Algorithms' });
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));

    expect(await screen.findByRole('heading', { name: 'Study rooms' })).toBeInTheDocument();
    const skipCall = stub.calls.find((c) => c.method === 'PUT' && c.path === '/api/users/onboarding');
    expect(skipCall?.jsonBody).toEqual({ skip: true, timeZone: 'Asia/Ho_Chi_Minh' });
  });

  it('C6 & C7: stops camera track on account deletion and lets a second user log in cleanly afterwards', async () => {
    const user = userEvent.setup();
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [
            {
              kind: 'video',
              enabled: true,
              readyState: 'live',
              stop: stopTrack,
              addEventListener: vi.fn(),
              removeEventListener: vi.fn(),
            },
          ],
          getAudioTracks: () => [],
          getVideoTracks: () => [
            {
              kind: 'video',
              enabled: true,
              readyState: 'live',
              stop: stopTrack,
              addEventListener: vi.fn(),
              removeEventListener: vi.fn(),
            },
          ],
        })),
      },
    });
    stub.setRoute('DELETE', '/api/users/me', { status: 200, body: { ok: true } });
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'tok-user-2', user: fixtureOtherUser },
    });

    await enterRoom(user, fakeSocket);
    // Start a camera preview track inside an active call so a live track is active
    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(fakeSocket.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      fakeSocket.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-tok',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId: '11111111-1111-4111-8111-111111111111',
          mediaEpoch: 1,
        },
      });
    });
    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
    await user.click(await screen.findByRole('button', { name: /^Share camera$/i }));
    await waitFor(() =>
      expect(fakeSocket.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      fakeSocket.answerAck('media:source', { ok: true, data: { status: 'active', revision: 1 } });
    });

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(stopTrack).toHaveBeenCalled();

    // Second user logs in cleanly in the same app instance
    await user.click(screen.getByRole('button', { name: /^Login$/i }));
    await user.type(screen.getByPlaceholderText('you@example.com'), 'maya@example.com');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText('Maya Chen')).toBeInTheDocument();
    expect(screen.getByText('@mayachen')).toBeInTheDocument();
  });

  it('C8: roomConnection holds an ordinary disconnect drop while quiet and reconnects on resume()', async () => {
    const socket = createFakeSocket();
    const actions: RoomAction[] = [];
    const refreshSession = vi.fn(async () => ({ accessToken: 'refreshed-tok' }));
    let quiet = false;

    const conn = createRoomConnection({
      getSocket: () => socket as unknown as ReturnType<Parameters<typeof createRoomConnection>[0]['getSocket']>,
      refreshSession,
      getAccessToken: () => 'tok-1',
      onDispatch: (a) => actions.push(a),
      onEnded: () => {},
      onToast: () => {},
      getJoinParams: () => ({
        roomId: fixtureSnapshot.roomId,
        sessionId: fixtureSnapshot.sessionId ?? undefined,
        lurk: false,
        mediaState: { isMicOn: false, isCameraOn: false },
        status: 'reading',
      }),
      isQuiet: () => quiet,
    });

    conn.start();
    socket.connected = true;
    socket.trigger('connect');
    socket.answerJoin(fixtureSnapshot);
    actions.length = 0;

    quiet = true;
    socket.connected = false;
    socket.trigger('disconnect', 'transport close');

    expect(actions).toEqual([]);
    expect(refreshSession).not.toHaveBeenCalled();

    quiet = false;
    await act(async () => {
      conn.resume();
    });

    expect(actions.some((a) => a.type === 'CONNECTION_DROPPED')).toBe(true);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    conn.stop();
  });
});
