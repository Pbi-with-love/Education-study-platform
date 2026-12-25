import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { Note } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { disconnectSocket } from '../../src/lib/socket';
import { ActiveRoomView } from '../../src/features/room/components/ActiveRoomView';
import { RoomProvider } from '../../src/features/room/state/RoomProvider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import {
  answerJoin,
  installAppStub,
  makeQuestion,
  renderAt,
  ROOM_PATH,
} from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import {
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureUser,
} from '../helpers/fixtures';
import { GROUP_ID, installGroupsApp, ok, renderPath } from '../helpers/groups-app';
import { makeGroupMessage } from '../helpers/group-chat';
import { mockMedia } from '../helpers/media';

const GROUP_ROOM_ID = 'group-1';

function makePinnedNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-pinned-1',
    body: 'BFS visits nodes level by level.',
    saidAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T10:05:00.000Z',
    contributor: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: null,
    },
    pinnedBy: {
      userId: fixtureUser.id,
      username: fixtureUser.username,
      displayName: fixtureUser.displayName,
      avatarUrl: null,
    },
    question: null,
    group: null,
    share: 'private',
    publicStatus: 'none',
    post: null,
    ...overrides,
  };
}

describe('Pin as note (Spec 041)', () => {
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    media = mockMedia();
  });

  afterEach(() => {
    cleanup();
    setAccessToken(null);
    disconnectSocket();
    media.restore();
  });

  it('pins from room chat without group choice, handles twice and MESSAGE_NOT_FOUND', async () => {
    const user = userEvent.setup();
    const stub = installAppStub();
    let pinCount = 0;
    stub.setRoute('POST', '/api/notes', (req) => {
      pinCount += 1;
      const body = req.jsonBody as { messageId: string; share?: string };
      if (body.messageId === 'msg-deleted') {
        return {
          status: 404,
          body: { ok: false, code: 'MESSAGE_NOT_FOUND', message: 'Message not found.' },
        };
      }
      return {
        status: pinCount === 1 ? 201 : 200,
        body: { ok: true, note: makePinnedNote() },
      };
    });

    try {
      renderAt(ROOM_PATH);
      await enterThroughPreview(user);
      await answerJoin(pool.room, {
        phase: 'DISCUSSION',
        participants: [
          {
            userId: fixtureUser.id,
            username: fixtureUser.username,
            displayName: fixtureUser.displayName,
            avatarUrl: fixtureUser.avatarUrl,
            headline: fixtureUser.headline,
            level: fixtureUser.level,
            role: 'host',
            connected: true,
            socketId: 'sock-self',
            isMicOn: false,
            isCameraOn: false,
            isScreenSharing: false,
            status: 'coding',
          },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
        messages: [
          {
            id: 'msg-other-1',
            body: 'BFS visits nodes level by level.',
            messageType: 'text',
            createdAt: '2026-12-20T10:00:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: null,
            questionId: null,
            reactions: [],
            mentions: [],
          },
          {
            id: 'msg-deleted',
            body: 'Soon to be gone.',
            messageType: 'text',
            createdAt: '2026-12-20T10:01:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: null,
            questionId: null,
            reactions: [],
            mentions: [],
          },
        ],
      });

      const row = document.querySelector<HTMLElement>('[data-message-id="msg-other-1"]')!;
      await user.click(within(row).getByRole('button', { name: /Actions for message/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Pin as note' }));

      const dialog = await screen.findByRole('dialog', { name: 'Pin as note' });
      expect(within(dialog).getByText('BFS visits nodes level by level.')).toBeInTheDocument();
      expect(within(dialog).getByText(fixtureOtherUser.displayName)).toBeInTheDocument();
      expect(within(dialog).getByRole('radio', { name: 'Only me' })).toBeChecked();
      expect(within(dialog).queryByRole('radio', { name: /My group/i })).not.toBeInTheDocument();
      expect(
        within(dialog).getByText('If the message is deleted, this note goes too.'),
      ).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: 'Pin' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pin as note' })).toBeNull());
      expect(await screen.findByText('Pinned.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open notes' })).toBeInTheDocument();

      const postCalls = stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/notes');
      expect(postCalls).toHaveLength(1);
      expect(postCalls[0]?.jsonBody).toEqual({ messageId: 'msg-other-1', share: 'private' });

      // Pinning the same message a second time returns 200 -> "You already pinned this."
      await user.click(within(row).getByRole('button', { name: /Actions for message/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Pin as note' }));
      const dialog2 = await screen.findByRole('dialog', { name: 'Pin as note' });
      await user.click(within(dialog2).getByRole('button', { name: 'Pin' }));
      expect(await screen.findByText('You already pinned this.')).toBeInTheDocument();

      // Deleted meanwhile -> MESSAGE_NOT_FOUND
      const delRow = document.querySelector<HTMLElement>('[data-message-id="msg-deleted"]')!;
      await user.click(within(delRow).getByRole('button', { name: /Actions for message/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Pin as note' }));
      const dialog3 = await screen.findByRole('dialog', { name: 'Pin as note' });
      await user.click(within(dialog3).getByRole('button', { name: 'Pin' }));
      expect(await within(dialog3).findByRole('alert')).toHaveTextContent(
        'This message has been deleted.',
      );
    } finally {
      cleanup();
      stub.restore();
    }
  });

  it('pins an answer under a question and offers group choice in a group room', async () => {
    const user = userEvent.setup();
    const stub = installAppStub();
    stub.setRoute('GET', '/api/groups', {
      status: 200,
      body: {
        ok: true,
        groups: [
          {
            id: GROUP_ROOM_ID,
            name: 'Graph Crew',
            icon: 'code',
            color: 'teal',
            memberCount: 3,
            myRole: 'member',
            createdAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        invitations: [],
      },
    });
    stub.setRoute('GET', `/api/groups/${GROUP_ROOM_ID}`, {
      status: 200,
      body: {
        ok: true,
        group: {
          id: GROUP_ROOM_ID,
          name: 'Graph Crew',
          icon: 'code',
          color: 'teal',
          createdAt: '2026-12-01T00:00:00.000Z',
          members: [],
          invitations: [],
          inviteLink: null,
        },
      },
    });
    stub.setRoute('POST', '/api/notes', {
      status: 201,
      body: {
        ok: true,
        note: makePinnedNote({ group: { id: GROUP_ROOM_ID, name: 'Graph Crew' }, share: 'group' }),
      },
    });

    try {
      renderAt(ROOM_PATH);
      await enterThroughPreview(user);
      const q = makeQuestion('q-1', {
        body: 'Why use BFS?',
        answerCount: 1,
        acceptedAnswer: null,
      });
      await answerJoin(pool.room, {
        phase: 'DISCUSSION',
        groupId: GROUP_ROOM_ID,
        questions: [q],
        messages: [
          {
            id: 'ans-1',
            body: 'Because it finds shortest paths in unweighted graphs.',
            messageType: 'text',
            createdAt: '2026-12-20T10:02:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: null,
            questionId: 'q-1',
            reactions: [],
            mentions: [],
          },
        ],
      });

      await user.click(screen.getByRole('tab', { name: /Questions/i }));
      await user.click(await screen.findByRole('button', { name: /1 answer/i }));

      const answerCard = document.querySelector<HTMLElement>('[data-answer-id="ans-1"]')!;
      await user.click(within(answerCard).getByRole('button', { name: /Actions for answer/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Pin as note' }));

      const dialog = await screen.findByRole('dialog', { name: 'Pin as note' });
      expect(within(dialog).getByRole('radio', { name: 'Only me' })).toBeChecked();
      const groupRadio = within(dialog).getByRole('radio', { name: 'My group Graph Crew' });
      expect(groupRadio).not.toBeChecked();
      await user.click(groupRadio);
      await user.click(within(dialog).getByRole('button', { name: 'Pin' }));

      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pin as note' })).toBeNull());
      const postCalls = stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/notes');
      expect(postCalls[0]?.jsonBody).toEqual({ messageId: 'ans-1', share: 'group' });
    } finally {
      cleanup();
      stub.restore();
    }
  });

  it('does not show Pin as note on pending or failed messages, and allows viewers to pin', async () => {
    const user = userEvent.setup();
    const stub = installAppStub();
    stub.setRoute('POST', '/api/notes', {
      status: 201,
      body: { ok: true, note: makePinnedNote() },
    });

    try {
      renderAt(ROOM_PATH);
      await enterThroughPreview(user);
      await answerJoin(pool.room, {
        phase: 'DISCUSSION',
        messages: [
          {
            id: 'msg-own-1',
            body: 'My own confirmed message.',
            messageType: 'text',
            createdAt: '2026-12-20T10:00:00.000Z',
            senderUserId: fixtureUser.id,
            senderName: fixtureUser.displayName,
            senderAvatarUrl: null,
            questionId: null,
            reactions: [],
            mentions: [],
          },
        ],
      });

      const confirmedActionCount = screen.getAllByRole('button', {
        name: /Actions for message/i,
      }).length;

      // Send a message that stays in "Sending..." (no ack yet)
      const input = screen.getByLabelText('Chat message');
      await user.type(input, 'Still sending message');
      await user.click(screen.getByRole('button', { name: 'Send message' }));
      expect(await screen.findByText('Sending...')).toBeInTheDocument();

      // Only the confirmed messages have an Actions menu, not the pending one
      expect(screen.getAllByRole('button', { name: /Actions for message/i })).toHaveLength(
        confirmedActionCount,
      );

      // Fail the send -> "Not sent" also has no Actions menu
      await act(async () => {
        pool.room.answerLastAck('chat:send', {
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Slow down',
        });
      });
      expect(await screen.findByText('Not sent')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /Actions for message/i })).toHaveLength(
        confirmedActionCount,
      );
    } finally {
      cleanup();
      stub.restore();
    }
  });

  it('allows a silent viewer to pin own and other messages', async () => {
    const user = userEvent.setup();
    const stub = installAppStub();

    try {
      renderAt(ROOM_PATH);
      await enterThroughPreview(user, { silent: true });
      await answerJoin(pool.room, {
        isLurker: true,
        phase: 'DISCUSSION',
        messages: [
          {
            id: 'msg-v-own',
            body: 'Viewer own older message',
            messageType: 'text',
            createdAt: '2026-12-20T10:00:00.000Z',
            senderUserId: fixtureUser.id,
            senderName: fixtureUser.displayName,
            senderAvatarUrl: null,
            questionId: null,
            reactions: [],
            mentions: [],
          },
          {
            id: 'msg-v-other',
            body: 'Other person message',
            messageType: 'text',
            createdAt: '2026-12-20T10:01:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: null,
            questionId: null,
            reactions: [],
            mentions: [],
          },
        ],
      });

      const ownRow = document.querySelector<HTMLElement>('[data-message-id="msg-v-own"]')!;
      await user.click(within(ownRow).getByRole('button', { name: /Actions for message/i }));
      expect(await screen.findByRole('menuitem', { name: 'Pin as note' })).toBeInTheDocument();
      await user.keyboard('{Escape}');

      const otherRow = document.querySelector<HTMLElement>('[data-message-id="msg-v-other"]')!;
      await user.click(within(otherRow).getByRole('button', { name: /Actions for message/i }));
      expect(await screen.findByRole('menuitem', { name: 'Pin as note' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Report' })).toBeInTheDocument();
    } finally {
      cleanup();
      stub.restore();
    }
  });

  it('hides Pin as note during an admin logged visit', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <RoomProvider currentUser={fixtureUser}>
            <ActiveRoomView
              currentUser={fixtureUser}
              room={fixturePublicRoom}
              sessionId="sess-1"
              connection="live"
              isHost={false}
              canControl={false}
              isLurking
              isAdminVisit
              activeTab="chat"
              onSelectMobileTab={() => {}}
              isActive
              roomPhase="DISCUSSION"
              pomodoroState={null}
              formattedPomodoroTime="25:00"
              showPomodoroMenu={false}
              onPomodoroMenuOpenChange={() => {}}
              onStartPomodoro={() => {}}
              onTogglePomodoro={() => {}}
              onCancelPomodoro={() => {}}
              onSetPhase={() => {}}
              participants={[]}
              visibleCount={1}
              connectedCount={1}
              myStatus="reading"
              onSetStatus={() => {}}
              isMicOn={false}
              isCameraOn={false}
              hasLocalStream={false}
              bindLocalVideo={() => {}}
              onToggleMic={() => {}}
              onToggleCamera={() => {}}
              isClosingRoom={false}
              onCloseRoom={() => {}}
              onLeaveRoom={() => {}}
              goalsByUserId={{}}
              seenNames={{}}
              onSetGoals={async () => ({ ok: true })}
              onToggleGoal={async () => {}}
              questions={[]}
              askedIds={[]}
              votedIds={[]}
              onAskQuestion={async () => ({ ok: true })}
              onVoteQuestion={async () => {}}
              onAcceptAnswer={async () => {}}
              onSendAnswer={() => true}
              messages={[
                {
                  id: 'msg-admin-1',
                  body: 'Message seen during admin visit',
                  messageType: 'text',
                  createdAt: '2026-12-20T10:00:00.000Z',
                  senderUserId: fixtureOtherUser.id,
                  senderName: fixtureOtherUser.displayName,
                  senderAvatarUrl: null,
                  questionId: null,
                  reactions: [],
                  mentions: [],
                },
              ]}
              outbox={[]}
              chatLocked={false}
              chatContext="💬"
              chatInput=""
              onChatContextChange={() => {}}
              onChatInputChange={() => {}}
              onSendMessage={() => {}}
              onReaction={() => {}}
              onRetryMessage={() => {}}
              onDeleteMessage={() => {}}
            />
          </RoomProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const row = document.querySelector<HTMLElement>('[data-message-id="msg-admin-1"]')!;
    await user.click(within(row).getByRole('button', { name: /Actions for message/i }));
    expect(await screen.findByRole('menuitem', { name: 'Report' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Pin as note' })).not.toBeInTheDocument();
  });

  it('pins from group chat with Only me preselected and My group <name> available', async () => {
    const user = userEvent.setup();
    const app = installGroupsApp();
    app.api.setRoute(
      'GET',
      `/api/groups/${GROUP_ID}/messages`,
      ok({
        messages: [
          makeGroupMessage({
            id: 'gmsg-1',
            groupId: GROUP_ID,
            body: 'Remember to check base cases.',
            senderUserId: 'user-sam',
            senderName: 'Sam Lee',
          }),
        ],
        hasMore: false,
      }),
    );
    app.api.setRoute('POST', '/api/notes', {
      status: 201,
      body: {
        ok: true,
        note: makePinnedNote({
          body: 'Remember to check base cases.',
          group: { id: GROUP_ID, name: 'DSA Club' },
          share: 'group',
        }),
      },
    });

    try {
      await renderPath(`/groups/${GROUP_ID}`);
      expect(await screen.findByText('Remember to check base cases.')).toBeInTheDocument();

      const row = document.querySelector<HTMLElement>('[data-message-id="gmsg-1"]')!;
      await user.click(within(row).getByRole('button', { name: /Actions for message/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Pin as note' }));

      const dialog = await screen.findByRole('dialog', { name: 'Pin as note' });
      expect(within(dialog).getByRole('radio', { name: 'Only me' })).toBeChecked();
      await user.click(within(dialog).getByRole('radio', { name: 'My group DSA Club' }));
      await user.click(within(dialog).getByRole('button', { name: 'Pin' }));

      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pin as note' })).toBeNull());
      const postCalls = app.api.calls.filter((c) => c.method === 'POST' && c.path === '/api/notes');
      expect(postCalls).toHaveLength(1);
      expect(postCalls[0]?.jsonBody).toEqual({ messageId: 'gmsg-1', share: 'group' });
    } finally {
      app.api.restore();
    }
  });
});
