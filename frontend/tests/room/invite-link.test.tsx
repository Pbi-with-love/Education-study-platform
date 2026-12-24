import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import { adminViewText } from '../../src/lib/privacyTexts';
import {
  answerJoin,
  installAppStub,
  renderAt,
  ROOM_PATH,
  sent,
} from '../helpers/app';
import type { FetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixturePreview,
  fixtureUser,
} from '../helpers/fixtures';

describe('Spec 029 piece 4: invite links, preview, join, reconnect and refusals', () => {
  let stub: FetchStub;

  beforeEach(() => {
    fakeSocket.reset();
    disconnectSocket();
    stub = installAppStub();
    stub.setRoute(
      'GET',
      '/api/rooms/dsa-graph-sprint/preview?*',
      { status: 200, body: fixturePreview({ preview: { visibility: 'private' } }) },
    );
    stub.setRoute(
      'GET',
      '/api/rooms/room-1/preview?*',
      { status: 200, body: fixturePreview({ preview: { visibility: 'private' } }) },
    );
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    disconnectSocket();
    window.history.pushState(null, '', '/');
  });

  it('works logged out through login, sends inviteCode to preview and join, strips URL, and never leaks code', async () => {
    const user = userEvent.setup();
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Refresh token is required.' },
    });
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'tok-login', user: fixtureUser },
    });

    renderAt(`${ROOM_PATH}?invite=secret-code-123`);

    await user.type(await screen.findByLabelText(/Email/i), 'alex@example.com');
    await user.type(screen.getByLabelText(/Password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign In|Log In/i }));

    expect(await screen.findByRole('button', { name: /^Join room$/i })).toBeInTheDocument();
    expect(screen.getByText(adminViewText('this room'))).toBeInTheDocument();
    expect(window.location.search).toBe('?invite=secret-code-123');

    const previewCalls = stub.calls.filter(
      (c) => c.method === 'GET' && c.path.startsWith('/api/rooms/dsa-graph-sprint/preview?'),
    );
    expect(previewCalls.length).toBeGreaterThan(0);
    expect(previewCalls[0].url).toContain('inviteCode=secret-code-123');

    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await answerJoin(fakeSocket);
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    const joinCall = stub.calls.find(
      (c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join',
    );
    expect(joinCall?.jsonBody).toEqual({ silent: false, inviteCode: 'secret-code-123' });

    await waitFor(() => {
      expect(window.location.pathname).toBe(ROOM_PATH);
      expect(window.location.search).toBe('');
    });

    expect(JSON.stringify(window.localStorage)).not.toContain('secret-code-123');
    expect(JSON.stringify(window.sessionStorage)).not.toContain('secret-code-123');
    for (const spy of [consoleSpy, consoleErrorSpy, consoleWarnSpy]) {
      const output = spy.mock.calls.flat().map(String).join(' ');
      expect(output).not.toContain('secret-code-123');
      spy.mockRestore();
    }
  });

  it('does not show the admin line on a public room preview and ignores ?inviteCode=', async () => {
    stub.setRoute(
      'GET',
      '/api/rooms/dsa-graph-sprint/preview',
      { status: 200, body: fixturePreview({ preview: { visibility: 'public' } }) },
    );

    renderAt(`${ROOM_PATH}?inviteCode=ignored-code`);
    expect(await screen.findByRole('button', { name: /^Join room$/i })).toBeInTheDocument();
    expect(screen.queryByText(adminViewText('this room'))).not.toBeInTheDocument();

    const previewCall = stub.calls.find(
      (c) => c.method === 'GET' && c.path === '/api/rooms/dsa-graph-sprint/preview',
    );
    expect(previewCall?.url).not.toContain('inviteCode');
  });

  it('keeps ?invite= on slug redirect and cuts codes longer than 64 characters', async () => {
    const longCode = 'a'.repeat(65);
    const trimmed = 'a'.repeat(64);

    renderAt(`/rooms/room-1?invite=${longCode}`);
    expect(await screen.findByRole('button', { name: /^Join room$/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe(ROOM_PATH);
      expect(window.location.search).toBe(`?invite=${trimmed}`);
    });

    const previewCall = stub.calls.find(
      (c) => c.method === 'GET' && c.path.startsWith('/api/rooms/room-1/preview?'),
    );
    expect(previewCall?.url).toContain(`inviteCode=${trimmed}`);
    expect(previewCall?.url).not.toContain(longCode);
  });

  it('sends inviteCode on viewer room:join, reconnect, older messages, and preserves it on session lost', async () => {
    const user = userEvent.setup();
    const fifty = Array.from({ length: 50 }, (_, i) => ({
      id: `msg-${i + 1}`,
      body: `Message ${i + 1}`,
      messageType: 'text',
      createdAt: `2026-12-20T10:${String(i).padStart(2, '0')}:00.000Z`,
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
      questionId: null,
    }));
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 200,
      body: { ...fixtureJoinResponse, messages: fifty },
    });
    stub.setRoute('GET', '/api/rooms/room-1/messages?*', {
      status: 200,
      body: { ok: true, messages: [], hasMore: false },
    });

    renderAt(`${ROOM_PATH}?invite=viewer-code`);
    await user.click(await screen.findByRole('button', { name: /^Watch silently$/i }));
    await answerJoin(fakeSocket, { isLurker: true, messages: fifty });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    const firstJoin = sent(fakeSocket, 'room:join')[0] as { inviteCode?: string; lurk?: boolean };
    expect(firstJoin.lurk).toBe(true);
    expect(firstJoin.inviteCode).toBe('viewer-code');

    // Load older messages sends inviteCode
    const loadOlderBtn = await screen.findByRole('button', { name: /Load older messages/i });
    await user.click(loadOlderBtn);
    await waitFor(() => {
      const msgCall = stub.calls.find(
        (c) => c.method === 'GET' && c.path.startsWith('/api/rooms/room-1/messages?'),
      );
      expect(msgCall?.url).toContain('inviteCode=viewer-code');
    });

    // Drop and reconnect: second room:join still has inviteCode
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });
    await waitFor(() => expect(sent(fakeSocket, 'room:join').length).toBeGreaterThanOrEqual(2));
    const secondJoin = sent(fakeSocket, 'room:join')[1] as { inviteCode?: string };
    expect(secondJoin.inviteCode).toBe('viewer-code');

    // Answer reconnect ok, then expire session on next disconnect
    await act(async () => {
      fakeSocket.answerJoin({ ...fixtureJoinResponse, roomId: 'room-1', isLurker: true, participants: [], viewerCount: 1, phase: 'DISCUSSION', timer: null, messages: fifty, serverTime: Date.now(), controllerUserId: null, goals: [], questions: [], myQuestions: { askedIds: [], votedIds: [] }, groupId: null });
    });

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Refresh expired.' },
    });
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    const state = window.history.state?.usr as { from?: string } | undefined;
    expect(state?.from).toBe('/rooms/room-1?invite=viewer-code');
  });

  it('sends a viewer whose invite expires on reconnect to the lobby with the message once, while first refusal stays on preview', async () => {
    const user = userEvent.setup();
    renderAt(`${ROOM_PATH}?invite=expiring-code`);

    // First refusal before live stays on preview
    await user.click(await screen.findByRole('button', { name: /^Watch silently$/i }));
    await waitFor(() => expect(fakeSocket.pendingAcks.some((p) => p.event === 'room:join')).toBe(true));
    await act(async () => {
      fakeSocket.answerLastAck('room:join', {
        ok: false,
        code: 'ROOM_FULL',
        message: 'This room is full.',
      });
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('This room is full right now.');
    expect(window.location.pathname).toBe(ROOM_PATH);

    // Now succeed, go live, then drop and get INVITE_INVALID on reconnect
    await user.click(screen.getByRole('button', { name: /^Watch silently$/i }));
    await answerJoin(fakeSocket, { isLurker: true });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });
    await waitFor(() => expect(fakeSocket.pendingAcks.some((p) => p.event === 'room:join')).toBe(true));
    await act(async () => {
      fakeSocket.answerLastAck('room:join', {
        ok: false,
        code: 'INVITE_INVALID',
        message: 'This invite is no longer valid.',
      });
    });

    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));
    const matches = await screen.findAllByText(
      'This invite link no longer works. Ask the host for a new one.',
    );
    expect(matches).toHaveLength(1);
  });
});
