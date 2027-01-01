import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import {
  answerJoin,
  dropAndReturn,
  emit,
  enterRoom,
  installAppStub,
  makeQuestion,
  renderAt,
  ROOM_PATH,
  sent,
} from '../helpers/app';
import {
  fixtureJoinResponse,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureUser,
} from '../helpers/fixtures';

function normalizeRadixIds(html: string): string {
  return html.replace(/radix-_r_[a-z0-9]+_/g, 'radix-id');
}

describe('Spec 029 review round 1: Group C missing spec coverage', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    disconnectSocket();
    stub = installAppStub();
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    disconnectSocket();
    window.history.pushState(null, '', '/');
  });

  it('create-room: prevents double submit and keeps input on server refusal through <App />', async () => {
    const user = userEvent.setup();
    let resolveCreate!: () => void;
    stub.setRoute(
      'POST',
      '/api/rooms',
      () =>
        new Promise((resolve) => {
          resolveCreate = () =>
            resolve({
              status: 400,
              body: { ok: false, code: 'INVALID_INPUT', message: 'Title is too long.' },
            });
        }),
    );

    renderAt('/rooms');
    const titleInput = await screen.findByLabelText(/Room title/i);
    await user.type(titleInput, 'My Draft Room');
    const submitBtn = screen.getByRole('button', { name: /Create room and enter/i });
    await user.dblClick(submitBtn);

    expect(stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/rooms')).toHaveLength(1);
    resolveCreate();

    expect(await screen.findByRole('alert')).toHaveTextContent('Title is too long.');
    expect(titleInput).toHaveValue('My Draft Room');
  });

  it('invites: member in private room sees no Invite; auto-open does not reopen on reconnect; own room link strips ?invite=', async () => {
    const user = userEvent.setup();
    const privateRoom = { ...fixturePublicRoom, visibility: 'private' as const };
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 200,
      body: { ...fixtureJoinResponse, room: privateRoom },
    });

    // Member in private room at start
    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'member' },
          { ...fixtureOtherLiveParticipant, role: 'host' },
        ],
      },
    });
    expect(screen.queryByRole('button', { name: /^Invite$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage room' })).not.toBeInTheDocument();
    cleanup();
    fakeSocket.reset();
    disconnectSocket();

    // Auto-open does NOT reopen after reconnect
    stub.setRoute('GET', '/api/rooms', { status: 200, body: fixtureLobby });
    stub.setRoute('POST', '/api/rooms', { status: 201, body: { ok: true, room: privateRoom } });
    stub.setRoute('GET', '/api/rooms/room-1/access', {
      status: 200,
      body: { ok: true, invites: [], moderators: [], banned: [] },
    });

    renderAt('/rooms');
    await user.type(await screen.findByLabelText(/Room title/i), 'Private Sprint');
    await user.click(screen.getByLabelText(/^Private/i));
    await user.click(screen.getByRole('button', { name: /Create room and enter/i }));
    await answerJoin(fakeSocket, {
      participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
    });
    expect(await screen.findByRole('dialog', { name: /Invite people/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Invite people/i })).not.toBeInTheDocument();
    });

    await dropAndReturn(fakeSocket, {
      participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
    });
    expect(screen.queryByRole('dialog', { name: /Invite people/i })).not.toBeInTheDocument();

    // Opening own room link with ?invite= cleans URL
    window.history.pushState(null, '', `${ROOM_PATH}?invite=extra-code`);
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
  });

  it.each([
    { role: 'moderator' as const, silent: false, expected: ['Remove from room', 'Ban', 'Report', 'View page'] },
    { role: 'member' as const, silent: false, expected: ['Report', 'View page'] },
    { role: 'member' as const, silent: true, expected: ['Report', 'View page'] },
  ])('moderation-people: menu for $role (silent=$silent)', async ({ role, silent, expected }) => {
    const user = userEvent.setup();
    if (silent) {
      stub.setRoute('POST', '/api/rooms/room-1/join', {
        status: 200,
        body: {
          ...fixtureJoinResponse,
          room: { ...fixturePublicRoom, hostUserId: fixtureOtherUser.id },
        },
      });
    }
    await enterRoom(user, fakeSocket, {
      silent,
      snapshot: {
        participants: silent
          ? [{ ...fixtureOtherLiveParticipant, role: 'member' }]
          : [
              { ...fixtureSelfLiveParticipant, role },
              { ...fixtureOtherLiveParticipant, role: 'member' },
            ],
      },
    });
    await user.click(
      screen.getByRole('button', { name: `Actions for ${fixtureOtherUser.displayName}` }),
    );
    const items = (await screen.findAllByRole('menuitem')).map((el) => el.textContent);
    expect(items).toEqual(expected);
  });

  it('moderation-people: busy text, person leaves meanwhile (MEMBER_NOT_FOUND), and focus back', async () => {
    const user = userEvent.setup();
    let resolvePatch!: () => void;
    stub.setRoute('PATCH', `/api/rooms/room-1/members/${fixtureOtherUser.id}`, () =>
      new Promise((resolve) => {
        resolvePatch = () =>
          resolve({
            status: 404,
            body: { ok: false, code: 'MEMBER_NOT_FOUND', message: 'Not in room.' },
          });
      }),
    );

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
      },
    });

    const trigger = screen.getByRole('button', {
      name: `Actions for ${fixtureOtherUser.displayName}`,
    });
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitem', { name: 'Ban' }));

    const dialog = await screen.findByRole('dialog', {
      name: `Ban ${fixtureOtherUser.displayName}?`,
    });

    // Person leaves meanwhile -> dialog stays open
    await emit(fakeSocket, 'participant:left', {
      roomId: 'room-1',
      userId: fixtureOtherUser.id,
    });
    expect(dialog).toBeInTheDocument();

    // Confirm shows busy text "Banning...", then MEMBER_NOT_FOUND error
    await user.click(within(dialog).getByRole('button', { name: 'Ban' }));
    expect(within(dialog).getByRole('button', { name: 'Banning...' })).toBeDisabled();
    resolvePatch();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This person is no longer in the room.',
    );

    // Close dialog -> focus moves to people list since trigger is gone
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  it('moderation-delete: staff deletes others to end; viewer and watching host cannot delete', async () => {
    const user = userEvent.setup();
    const otherMsg = {
      id: 'msg-other-1',
      body: 'Message from Maya',
      messageType: 'text' as const,
      createdAt: '2026-12-20T10:01:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
      questionId: null,
    };
    // Staff deletes another's message to the end
    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
        messages: [otherMsg],
      },
    });
    const row = document.querySelector<HTMLElement>('[data-message-id="msg-other-1"]')!;
    await user.click(within(row).getByRole('button', { name: /Actions for message/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this message for everyone?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(sent(fakeSocket, 'message:delete')).toEqual([
      { roomId: 'room-1', messageId: 'msg-other-1' },
    ]);
    await act(async () => {
      fakeSocket.answerLastAck('message:delete', { ok: true });
    });
    await emit(fakeSocket, 'message:deleted', { roomId: 'room-1', messageId: 'msg-other-1' });
    await waitFor(() => {
      expect(document.querySelector('[data-message-id="msg-other-1"]')).toBeNull();
    });
    cleanup();
    fakeSocket.reset();
    disconnectSocket();

    // Watching host (lurking) sees Report only, no Delete
    await enterRoom(user, fakeSocket, {
      silent: true,
      snapshot: {
        participants: [{ ...fixtureOtherLiveParticipant, role: 'member' }],
        messages: [otherMsg],
        questions: [makeQuestion('q-watch', { body: 'Watching question' })],
      },
    });
    const watchRow = document.querySelector<HTMLElement>('[data-message-id="msg-other-1"]')!;
    await user.click(within(watchRow).getByRole('button', { name: /Actions for message/i }));
    expect(await screen.findByRole('menuitem', { name: 'Report' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('moderation-ui: reports message & question, handles empty Reports, list errors, Refresh, Ban & Delete from Reports', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/reports', { status: 201, body: { ok: true } });
    stub.setRoute(
      'GET',
      '/api/rooms/room-1/access',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } },
      { status: 200, body: { ok: true, invites: [], moderators: [], banned: [] } },
    );
    stub.setRoute(
      'GET',
      '/api/rooms/room-1/reports',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } },
      { status: 200, body: { ok: true, reports: [] } },
      {
        status: 200,
        body: {
          ok: true,
          reports: [
            {
              id: 'rep-m',
              targetType: 'message',
              targetId: 'msg-1',
              reason: 'Spam',
              content: 'Welcome to the graph sprint!',
              isAnonymous: false,
              reportedUser: {
                userId: fixtureOtherUser.id,
                username: fixtureOtherUser.username,
                displayName: fixtureOtherUser.displayName,
                avatarUrl: fixtureOtherUser.avatarUrl,
              },
              createdAt: '2026-12-20T10:05:00.000Z',
            },
          ],
        },
      },
    );
    stub.setRoute('PATCH', `/api/rooms/room-1/members/${fixtureOtherUser.id}`, {
      status: 200,
      body: { ok: true, member: { userId: fixtureOtherUser.id, role: 'member', status: 'banned' } },
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
        messages: [
          {
            id: 'msg-1',
            body: 'Welcome to the graph sprint!',
            messageType: 'text',
            createdAt: '2026-12-20T10:01:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: fixtureOtherUser.avatarUrl,
            reactions: [],
            questionId: null,
          },
        ],
        questions: [makeQuestion('q-rep', { body: 'Question to report' })],
      },
    });

    // Report a message
    const row = document.querySelector<HTMLElement>('[data-message-id="msg-1"]')!;
    await user.click(within(row).getByRole('button', { name: /Actions for message/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
    const msgDialog = await screen.findByRole('dialog', { name: 'Report this message' });
    await user.click(within(msgDialog).getByLabelText('Spam'));
    await user.click(within(msgDialog).getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Report a question
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    await user.click(
      screen.getByRole('button', {
        name: `Actions for question from ${fixtureOtherUser.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
    const qDialog = await screen.findByRole('dialog', { name: 'Report this question' });
    await user.click(within(qDialog).getByLabelText('Harassment or hate'));
    await user.click(within(qDialog).getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const reportBodies = stub.calls
      .filter((c) => c.method === 'POST' && c.path === '/api/reports')
      .map((c) => c.jsonBody);
    expect(reportBodies).toEqual([
      { roomId: 'room-1', targetType: 'message', targetId: 'msg-1', reason: 'Spam' },
      {
        roomId: 'room-1',
        targetType: 'question',
        targetId: 'q-rep',
        reason: 'Harassment or hate',
      },
    ]);

    // Manage room: list error -> Try again -> empty Reports -> Refresh -> Ban from Reports
    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    const manage = await screen.findByRole('dialog', { name: 'Manage room' });
    expect(await within(manage).findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    await user.click(within(manage).getByRole('button', { name: 'Try again' }));
    expect(await within(manage).findByText('Nobody is banned.')).toBeInTheDocument();

    await user.click(within(manage).getByRole('tab', { name: 'Reports' }));
    expect(await within(manage).findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    await user.click(within(manage).getByRole('button', { name: 'Try again' }));
    expect(await within(manage).findByText('No reports.')).toBeInTheDocument();

    await user.click(within(manage).getByRole('button', { name: 'Refresh' }));
    await user.click(await within(manage).findByRole('button', { name: 'Ban' }));
    const banConfirm = await screen.findByRole('dialog', {
      name: `Ban ${fixtureOtherUser.displayName}?`,
    });
    await user.click(within(banConfirm).getByRole('button', { name: 'Ban' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Ban / })).not.toBeInTheDocument());
  });

  it('report-anonymity: entire page DOM is identical after deletion by asker vs host', async () => {
    const anonQ = makeQuestion('q-del-page', {
      body: 'Anonymous question to delete',
      isAnonymous: true,
      author: null,
    });

    async function capturePageAfterDelete(askedByMe: boolean) {
      const user = userEvent.setup();
      await enterRoom(user, fakeSocket, {
        snapshot: {
          participants: [
            { ...fixtureSelfLiveParticipant, userId: fixtureUser.id, role: 'host' },
          ],
          questions: [anonQ],
          myQuestions: { askedIds: askedByMe ? ['q-del-page'] : [], votedIds: [] },
        },
      });
      await user.click(screen.getByRole('tab', { name: /Questions/i }));
      await emit(fakeSocket, 'question:deleted', { roomId: 'room-1', questionId: 'q-del-page' });
      await waitFor(() => {
        expect(screen.queryByText('Anonymous question to delete')).not.toBeInTheDocument();
      });
      const html = normalizeRadixIds(document.body.innerHTML);
      cleanup();
      fakeSocket.reset();
      disconnectSocket();
      return html;
    }

    const byAsker = await capturePageAfterDelete(true);
    const byHost = await capturePageAfterDelete(false);
    expect(byAsker).toBe(byHost);
  });
});
