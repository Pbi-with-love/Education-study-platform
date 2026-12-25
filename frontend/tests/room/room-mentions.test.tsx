import React from 'react';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser, LiveParticipant, Question, RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import StudyRoom from '../helpers/room';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';
import { GROUP_ID, makeGroup } from '../helpers/groups';

const carol: LiveParticipant = {
  userId: 'user-3',
  username: 'samlee',
  displayName: 'Sam Lee',
  avatarUrl: null,
  headline: 'Graphs',
  level: 3,
  role: 'member',
  connected: true,
  socketId: 'sock-sam',
  isMicOn: false,
  isCameraOn: false,
  isScreenSharing: false,
  status: 'reading',
};

function setupRoom(snapshotOverrides: Partial<RoomSnapshot> = {}, extraRoutes: Record<string, unknown> = {}) {
  const stub = installFetchStub({
    'GET /api/rooms': { status: 200, body: fixtureLobby },
    'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
    'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
    ...extraRoutes,
  });
  const snapshot: RoomSnapshot = {
    ...fixtureSnapshot,
    ...snapshotOverrides,
  };
  return { stub, snapshot };
}

async function enter(
  user: ReturnType<typeof userEvent.setup>,
  snapshot: RoomSnapshot,
  currentUser: AuthUser = fixtureUser,
) {
  render(<StudyRoom currentUser={currentUser} />);
  await joinFromLobby(user);
  await waitFor(() => expect(fakeSocket.pendingAcks.some((a) => a.event === 'room:join')).toBe(true));
  act(() => {
    fakeSocket.answerJoin(snapshot);
  });
  await screen.findByText('Live Chat');
}

describe('Spec 039: Room mentions', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    localStorage.clear();
    setAccessToken('tok-room-mentions');
  });

  afterEach(() => {
    stub?.restore();
  });

  it('lists room participants (excluding self and viewers), sends mentionIds in chat:send, and highlights mentions + "Mentions you"', async () => {
    const user = userEvent.setup();
    const setup = setupRoom({ viewerCount: 5 });
    stub = setup.stub;
    await enter(user, setup.snapshot);

    const input = screen.getByRole('combobox', { name: 'Chat message' });
    await user.type(input, 'hi @');

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Maya Chen');
    expect(options[0]).not.toHaveTextContent('Alex Rivera');

    await user.keyboard('{Enter}');
    expect(input).toHaveValue('hi @mayachen ');
    await user.type(input, 'check this{Enter}');

    const sent = fakeSocket.emitted.find((e) => e.event === 'chat:send');
    expect(sent?.args[0]).toMatchObject({
      body: 'hi @mayachen check this',
      mentionIds: [fixtureOtherUser.id],
    });

    // Incoming message mentioning current user highlights and shows "Mentions you"
    act(() => {
      fakeSocket.trigger('chat:new', {
        id: 'msg-mention-me',
        roomId: 'room-1',
        sessionId: 'session-1',
        body: 'hello @alexrivera and @stranger',
        messageType: 'text',
        questionId: null,
        createdAt: '2026-12-20T10:12:00.000Z',
        senderUserId: fixtureOtherUser.id,
        senderName: fixtureOtherUser.displayName,
        senderAvatarUrl: fixtureOtherUser.avatarUrl,
        clientMessageId: null,
        mentions: [{ userId: fixtureUser.id, username: fixtureUser.username }],
      });
    });

    const msgEl = await screen.findByText('Mentions you');
    const bubble = msgEl.closest('[data-message-id="msg-mention-me"]') as HTMLElement;
    expect(within(bubble).getByText('@alexrivera')).toHaveClass('font-bold', 'text-primary');
    expect(within(bubble).queryByText('@stranger')).not.toBeInTheDocument();
    expect(bubble).toHaveTextContent('hello @alexrivera and @stranger');
  });

  it('in a group room as a member, includes absent group members in mention list; as a guest (404), only room participants', async () => {
    const user = userEvent.setup();
    const group = makeGroup('owner'); // has me, maya, sam
    const memberSetup = setupRoom(
      {
        groupId: GROUP_ID,
        participants: [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant],
      },
      {
        [`GET /api/groups/${GROUP_ID}`]: { status: 200, body: { ok: true, group } },
      },
    );
    stub = memberSetup.stub;
    await enter(user, memberSetup.snapshot);

    // Wait for group members to load
    const input = screen.getByRole('combobox', { name: 'Chat message' });
    await user.type(input, '@sam');
    expect(await screen.findByRole('option', { name: /Sam Lee/ })).toBeInTheDocument();

    cleanup();
    window.history.replaceState(null, '', '/');
    stub.restore();
    fakeSocket.reset();

    // Now as a guest in the group's room: GET /api/groups/:id returns 404
    const guestSetup = setupRoom(
      {
        groupId: GROUP_ID,
        participants: [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant],
      },
      {
        [`GET /api/groups/${GROUP_ID}`]: {
          status: 404,
          body: { ok: false, code: 'GROUP_NOT_FOUND', message: 'Not found' },
        },
      },
    );
    stub = guestSetup.stub;
    await enter(user, guestSetup.snapshot);

    const guestInput = screen.getByRole('combobox', { name: 'Chat message' });
    await user.type(guestInput, '@');
    const opts = screen.getAllByRole('option');
    expect(opts).toHaveLength(1);
    expect(opts[0]).toHaveTextContent('Maya Chen');
    expect(screen.queryByRole('option', { name: /Sam Lee/ })).not.toBeInTheDocument();
  });

  it('supports mentions in answers to questions, not in the ask-question input, and preserves anonymous question secrecy', async () => {
    const user = userEvent.setup();
    const anonQuestion: Question = {
      id: 'q-1',
      body: 'How does Bellman-Ford handle negative cycles?',
      isAnonymous: true,
      author: null,
      createdAt: '2026-12-20T10:10:00.000Z',
      voteCount: 0,
      answerCount: 1,
      acceptedAnswer: null,
    };
    const answerMsg = {
      id: 'msg-ans-1',
      questionId: 'q-1',
      body: 'Good point @alexrivera',
      messageType: 'text',
      createdAt: '2026-12-20T10:11:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
      mentions: [{ userId: fixtureUser.id, username: fixtureUser.username }],
    };

    const setup = setupRoom({
      participants: [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant, carol],
      questions: [anonQuestion],
      myQuestions: { askedIds: [], votedIds: [] },
      messages: [answerMsg],
    });
    stub = setup.stub;
    await enter(user, setup.snapshot);

    // Switch to Questions tab
    await user.click(screen.getByRole('tab', { name: /Questions/ }));

    // Ask-question input must NOT open a mention list
    const askInput = screen.getByLabelText('Ask a question');
    await user.type(askInput, '@ma');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Expand question answers
    const questionsSection = screen.getByLabelText('Questions');
    await user.click(within(questionsSection).getByRole('button', { name: /1 answer/i }));
    expect(within(questionsSection).getByText('Mentions you')).toBeInTheDocument();
    expect(within(questionsSection).getByText('@alexrivera')).toHaveClass('font-bold', 'text-primary');

    // Mention in answer input sends mentionIds + questionId and never marks any option as asker
    const answerInput = screen.getByRole('combobox', { name: 'Write an answer' });
    await user.type(answerInput, 'See @ma');
    const option = screen.getByRole('option', { name: /Maya Chen/ });
    expect(option).not.toHaveTextContent(/asker|asked/i);
    await user.keyboard('{Enter}');
    await user.type(answerInput, 'notes{Enter}');

    const sent = fakeSocket.emitted.find((e) => e.event === 'chat:send');
    expect(sent?.args[0]).toMatchObject({
      questionId: 'q-1',
      body: 'See @mayachen notes',
      mentionIds: [fixtureOtherUser.id],
    });
  });
});
