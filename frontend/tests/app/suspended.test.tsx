import { act, screen, waitFor } from '@testing-library/react';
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

import { setAccessToken } from '../../src/lib/http';
import { ROOM_PATH, enterRoom, installAppStub, renderAt } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const UNTIL = '2027-01-02T12:00:00.000Z';
const HEADING = 'This account is suspended';
const refused = (until: string | null = UNTIL) => ({
  status: 403,
  body: { ok: false, code: 'SUSPENDED', message: 'This account is suspended.', until },
});
const session = { status: 200, body: { ok: true, accessToken: 'tok-again', user: fixtureUser } };
const noSession = { status: 401, body: { ok: false, code: 'UNAUTHENTICATED', message: 'No session.' } };

// The whole app is rendered in each case; the load of the machine must not decide.
vi.setConfig({ testTimeout: 20_000 });

let stub: ReturnType<typeof installAppStub>;

beforeEach(() => {
  fakeSocket.reset();
  window.localStorage.clear();
  stub = installAppStub();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  toast.dismiss();
  stub.restore();
  setAccessToken(null);
});

const screenShown = () => screen.findByRole('heading', { level: 1, name: HEADING }, { timeout: 5_000 });
const paths = (path: string) => stub.calls.filter((call) => call.path === path);
const roomsAsked = () => stub.calls.filter((call) => call.method === 'GET' && call.path.startsWith('/api/rooms')).length;

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
  await user.type(screen.getByLabelText('Password'), 'password123');
  await user.click(screen.getByRole('button', { name: /Sign in/i }));
}

/** Signed in on /explore, then suspended by the first answer. */
async function suspendedAtStart(until: string | null = UNTIL) {
  stub.setRoute('POST', '/api/auth/refresh', refused(until));
  renderAt('/explore');
  await screenShown();
}

/** Nothing leaves the page on its own for a minute. */
async function expectSilence() {
  const calls = stub.calls.length;
  const emitted = fakeSocket.emitted.length;
  const connects = fakeSocket.connect.mock.calls.length;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  vi.useRealTimers();
  expect(stub.calls).toHaveLength(calls);
  expect(fakeSocket.emitted).toHaveLength(emitted);
  expect(fakeSocket.connect.mock.calls).toHaveLength(connects);
}

describe('the suspended screen', () => {
  it('follows a login, with no error on the form first', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', noSession);
    stub.setRoute('POST', '/api/auth/login', refused());
    renderAt('/login');
    await screen.findByRole('button', { name: /Sign in/i });
    await signIn(user);
    expect(await screenShown()).toHaveFocus();
    expect(screen.queryByText('This account is suspended.')).not.toBeInTheDocument();
    await expectSilence();
  });

  it('does not follow a wrong password', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', noSession);
    stub.setRoute('POST', '/api/auth/login', {
      status: 401,
      body: { ok: false, code: 'INVALID_CREDENTIALS', message: 'Wrong email or password.' },
    });
    renderAt('/login');
    await screen.findByRole('button', { name: /Sign in/i });
    await signIn(user);
    expect(await screen.findByText('Wrong email or password.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: HEADING })).not.toBeInTheDocument();
  });

  it('follows the first refresh and keeps the address', async () => {
    await suspendedAtStart();
    expect(window.location.pathname).toBe('/explore');
    expect(paths('/api/auth/me')).toHaveLength(0);
    await expectSilence();
  });

  it('follows any later request, once for several refusals', async () => {
    for (const path of ['/api/users/metrics', '/api/users/achievements', '/api/users/skill-tree', '/api/users/feed', '/api/users/profile']) {
      stub.setRoute('GET', path, refused());
    }
    renderAt('/profile');
    await screenShown();
    expect(screen.getAllByRole('heading', { name: HEADING })).toHaveLength(1);
    await expectSilence();
  });

  it('follows a refresh after a 401', async () => {
    stub.setRoute('GET', '/api/users/profile', noSession);
    stub.setRoute('POST', '/api/auth/refresh', session, refused());
    renderAt('/profile');
    await screenShown();
    await expectSilence();
  });

  it.each(['before', 'after'])('follows the join answer %s the first live moment', async (when) => {
    const user = userEvent.setup();
    if (when === 'before') {
      renderAt(ROOM_PATH);
      await enterThroughPreview(user);
    } else {
      await enterRoom(user, fakeSocket);
      await act(async () => {
        fakeSocket.connected = false;
        fakeSocket.trigger('disconnect', 'transport close');
      });
    }
    await waitFor(() => expect(fakeSocket.pendingAcks.some((p) => p.event === 'room:join')).toBe(true), {
      timeout: 4_000,
    });
    const join = fakeSocket.pendingAcks.filter((p) => p.event === 'room:join').at(-1)!;
    await act(async () => {
      join.ack({ ok: false, code: 'SUSPENDED', message: 'This account is suspended.', until: UNTIL });
    });
    await screenShown();
    expect(window.location.pathname).toBe(ROOM_PATH);
    await expectSilence();
  });

  it('follows the live connection without a click', async () => {
    renderAt('/explore');
    await screen.findAllByText('DSA - Graph Sprint');
    stub.setRoute('POST', '/api/auth/refresh', refused());
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'io server disconnect');
    });
    await screenShown();
    await expectSilence();
    expect(fakeSocket.connected).toBe(false);
  });

  it('turns camera and mic off and says nothing about the room', async () => {
    const user = userEvent.setup();
    const media = mockMedia();
    try {
      await enterRoom(user, fakeSocket);
      await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
      // Camera is gated behind Join video; clicking Join video -> preview -> Share camera starts track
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
      await waitFor(() => expect(media.tracks).not.toHaveLength(0));
      stub.setRoute('POST', '/api/auth/refresh', refused());
      await act(async () => {
        fakeSocket.connected = false;
        fakeSocket.trigger('disconnect', 'transport close');
      });
      await screenShown();
      for (const track of media.tracks) expect(track.stop).toHaveBeenCalled();
      // A dismissed toast leaves after its animation.
      await waitFor(() => expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0), {
        timeout: 5_000,
      });
    } finally {
      media.restore();
    }
  });

  it('follows account deletion, with no toast', async () => {
    const user = userEvent.setup();
    stub.setRoute('DELETE', '/api/users/me', refused());
    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: /Delete account/i }));
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));
    await screenShown();
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0);
  });

  it.each(['Europe/Berlin', 'Asia/Ho_Chi_Minh'])('says when it ends, in %s', async (zone) => {
    const Format = Intl.DateTimeFormat;
    const resolved = Format.prototype.resolvedOptions;
    vi.spyOn(Format.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...resolved.call(this), timeZone: zone };
    });
    await suspendedAtStart();
    const expected = new Format('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone: zone,
    }).format(new Date(UNTIL));
    expect(screen.getByText(`You can use Nexus again on ${expected}.`)).toBeInTheDocument();
    expect(screen.getByText('Your account and your data are kept. The reason is not shown here.')).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('says that only an admin can lift it when there is no end', async () => {
    await suspendedAtStart(null);
    expect(screen.getByText('It stays suspended until an admin lifts it.')).toBeInTheDocument();
    expect(screen.queryByText(/You can use Nexus again/)).not.toBeInTheDocument();
  });
});

describe('Try again', () => {
  const again = () => userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

  it('asks once, shows the busy word, and brings me back to the same address', async () => {
    await suspendedAtStart();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    stub.setRoute('POST', '/api/auth/refresh', () => gate.then(() => session));
    const before = paths('/api/auth/refresh').length;
    await again();
    const busy = screen.getByRole('button', { name: 'Checking...' });
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    await userEvent.setup().click(busy);
    await act(async () => release());
    expect((await screen.findAllByText('DSA - Graph Sprint')).length).toBeGreaterThan(0);
    expect(window.location.pathname).toBe('/explore');
    expect(paths('/api/auth/refresh')).toHaveLength(before + 1);
    expect(paths('/api/auth/me')).toHaveLength(0);
  });

  it('asks for everything again: nothing of the old session is kept', async () => {
    renderAt('/explore');
    await screen.findAllByText('DSA - Graph Sprint');
    stub.setRoute('POST', '/api/auth/refresh', refused());
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'io server disconnect');
    });
    await screenShown();
    const asked = roomsAsked();
    stub.setRoute('POST', '/api/auth/refresh', session);
    await again();
    await screen.findAllByText('DSA - Graph Sprint');
    expect(roomsAsked()).toBeGreaterThan(asked);
  });

  it('says "Still suspended." with the new end', async () => {
    await suspendedAtStart();
    stub.setRoute('POST', '/api/auth/refresh', refused(null));
    await again();
    expect(await screen.findByText('Still suspended.')).toHaveAttribute('role', 'status');
    expect(screen.getByText('It stays suspended until an admin lifts it.')).toBeInTheDocument();
    await expectSilence();
  });

  it('says it could not check, and empties the line at the next try', async () => {
    await suspendedAtStart();
    stub.setRoute('POST', '/api/auth/refresh', { status: 500, body: { ok: false, code: 'INTERNAL' } });
    await again();
    expect(await screen.findByText('Could not check. Try again.')).toBeInTheDocument();
    // Held, and released at the end: a refresh that never answers would be shared with the next test.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    stub.setRoute('POST', '/api/auth/refresh', () => gate.then(() => session));
    await again();
    expect(screen.getByRole('status')).toHaveTextContent('');
    await act(async () => release());
  });

  it('goes to the login page when the session is gone, and brings me back after it', async () => {
    const user = userEvent.setup();
    await suspendedAtStart();
    stub.setRoute('POST', '/api/auth/refresh', noSession);
    await again();
    await screen.findByRole('button', { name: /Sign in/i });
    expect(window.location.pathname).toBe('/login');
    stub.setRoute('POST', '/api/auth/login', session);
    await signIn(user);
    await waitFor(() => expect(window.location.pathname).toBe('/explore'));
  });
});

describe('Log out', () => {
  const logOut = () => userEvent.setup().click(screen.getByRole('button', { name: 'Log out' }));

  it('goes to the login page, and somebody else can sign in', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/logout', { status: 200, body: { ok: true, message: 'Logged out.' } });
    await suspendedAtStart();
    await logOut();
    await screen.findByRole('button', { name: /Sign in/i });
    expect(window.location.pathname).toBe('/login');
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'tok-other', user: fixtureOtherUser },
    });
    await signIn(user);
    await screen.findAllByText('DSA - Graph Sprint');
    expect(window.location.pathname).toBe('/explore');
  });

  it('stays and says so when it failed', async () => {
    await suspendedAtStart();
    stub.setRoute('POST', '/api/auth/logout', { status: 500, body: { ok: false, code: 'INTERNAL' } });
    await logOut();
    expect(await screen.findByText('Could not log out. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: HEADING })).toBeInTheDocument();
  });
});
