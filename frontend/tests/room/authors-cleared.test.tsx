import React from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question, RoomSnapshot } from '@nexus/contracts';
import type { TypedSocket } from '../../src/lib/socket';
import { createRoomConnection } from '../../src/features/room/state/roomConnection';
import {
  initialRoomState,
  roomReducer,
  type RoomAction,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../helpers/room';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub, type StubResponse } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

const UNRELATED_USER = {
  id: 'user-3',
  username: 'samlee',
  displayName: 'Sam Lee',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=sam',
};

function makeMsg(id: string, overrides: Partial<RoomSnapshot['messages'][number]> = {}) {
  return {
    id,
    body: `Message ${id}`,
    messageType: 'text' as const,
    createdAt: '2026-12-20T10:00:00.000Z',
    senderUserId: fixtureOtherUser.id,
    senderName: fixtureOtherUser.displayName,
    senderAvatarUrl: fixtureOtherUser.avatarUrl,
    reactions: [] as { reaction: string; userId: string; username: string }[],
    questionId: null as string | null,
    ...overrides,
  };
}

function makeQ(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    body: `Question ${id}`,
    isAnonymous: false,
    author: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: fixtureOtherUser.avatarUrl,
    },
    createdAt: '2026-12-20T10:00:00.000Z',
    voteCount: 2,
    answerCount: 1,
    acceptedAnswer: null,
    ...overrides,
  };
}

function authorsClearedAction(roomId: string, messageIds: string[]): RoomAction {
  return {
    type: 'EVENT_AUTHORS_CLEARED',
    payload: { roomId, messageIds },
  } as unknown as RoomAction;
}

function liveState(snapshotOverrides: Partial<RoomSnapshot> = {}): RoomState {
  let state = roomReducer(initialRoomState, {
    type: 'STAY_START',
    room: fixturePublicRoom,
    sessionId: 'session-1',
    myUserId: fixtureUser.id,
    isLurking: false,
    initialMessages: [],
  });
  state = roomReducer(state, {
    type: 'SNAPSHOT_APPLIED',
    snapshot: { ...fixtureSnapshot, ...snapshotOverrides },
    receivedAt: Date.now(),
  });
  return state;
}

describe('Spec 060: room:authors-cleared socket lifecycle (roomConnection)', () => {
  it('subscribes on active socket, unsubscribes on stop, and ignores stale/closed connections', async () => {
    const firstSocket = createFakeSocket();
    const secondSocket = createFakeSocket();
    let current = firstSocket;
    const dispatched: RoomAction[] = [];

    const conn = createRoomConnection({
      getSocket: () => current as unknown as TypedSocket,
      refreshSession: async () => ({ accessToken: 'tok-refresh' }),
      getAccessToken: () => 'tok-1',
      now: () => fixtureSnapshot.serverTime,
      onDispatch: (action) => dispatched.push(action),
      onEnded: () => {},
      onToast: () => {},
      getJoinParams: () => ({
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        lurk: false,
        mediaState: { isMicOn: false, isCameraOn: false },
        status: 'coding',
      }),
    });

    conn.start();
    firstSocket.answerJoin(fixtureSnapshot);
    await Promise.resolve();

    expect(firstSocket.on).toHaveBeenCalledWith('room:authors-cleared', expect.any(Function));

    firstSocket.trigger('room:authors-cleared', {
      roomId: fixturePublicRoom.id,
      messageIds: ['m-1'],
    });
    expect(dispatched).toContainEqual({
      type: 'EVENT_AUTHORS_CLEARED',
      payload: { roomId: fixturePublicRoom.id, messageIds: ['m-1'] },
    });

    const countBeforeStop = dispatched.length;
    conn.stop();
    expect(firstSocket.off).toHaveBeenCalledWith('room:authors-cleared', expect.any(Function));

    // Events arriving on a closed connection are ignored
    firstSocket.trigger('room:authors-cleared', {
      roomId: fixturePublicRoom.id,
      messageIds: ['m-2'],
    });
    expect(dispatched).toHaveLength(countBeforeStop);

    // Re-starting with a fresh socket ignores events on the stale socket
    current = secondSocket;
    conn.start();
    secondSocket.answerJoin(fixtureSnapshot);
    await Promise.resolve();

    const countAfterRestart = dispatched.length;
    firstSocket.trigger('room:authors-cleared', {
      roomId: fixturePublicRoom.id,
      messageIds: ['m-stale'],
    });
    expect(dispatched).toHaveLength(countAfterRestart);

    secondSocket.trigger('room:authors-cleared', {
      roomId: fixturePublicRoom.id,
      messageIds: ['m-fresh'],
    });
    expect(dispatched).toContainEqual({
      type: 'EVENT_AUTHORS_CLEARED',
      payload: { roomId: fixturePublicRoom.id, messageIds: ['m-fresh'] },
    });

    conn.stop();
  });
});

describe('Spec 060: room:authors-cleared reducer state (roomReducer)', () => {
  it('clears matched messages and acceptedAnswer while preserving text, order, reactions, question state, and unrelated authors', () => {
    const m1 = makeMsg('m-1', {
      body: 'BFS visits level by level.',
      questionId: 'q-anon',
      createdAt: '2026-12-20T10:01:00.000Z',
      reactions: [{ reaction: '👍', userId: fixtureUser.id, username: fixtureUser.username }],
    });
    const m2 = makeMsg('m-2', {
      body: 'Unrelated reply from Sam.',
      createdAt: '2026-12-20T10:02:00.000Z',
      senderUserId: UNRELATED_USER.id,
      senderName: UNRELATED_USER.displayName,
      senderAvatarUrl: UNRELATED_USER.avatarUrl,
    });
    const qAnon = makeQ('q-anon', {
      body: 'How does BFS guarantee shortest paths?',
      isAnonymous: true,
      author: null,
      voteCount: 5,
      answerCount: 2,
      acceptedAnswer: {
        messageId: 'm-1',
        body: m1.body,
        createdAt: m1.createdAt,
        senderUserId: fixtureOtherUser.id,
        senderName: fixtureOtherUser.displayName,
        senderAvatarUrl: fixtureOtherUser.avatarUrl,
      },
    });

    const initial = liveState({ messages: [m1, m2], questions: [qAnon] });
    const statusTextBefore = initial.statusText;
    const statusLogBefore = initial.statusLog;

    // Other room is ignored
    const afterOtherRoom = roomReducer(initial, authorsClearedAction('other-room', ['m-1']));
    expect(afterOtherRoom).toBe(initial);

    // Matching room clears m-1 in messages and acceptedAnswer
    const next = roomReducer(initial, authorsClearedAction(fixturePublicRoom.id, ['m-1']));

    expect(next.messages.map((m) => m.id)).toEqual(['m-1', 'm-2']);
    expect(next.messages[0]).toEqual({
      ...m1,
      senderUserId: null,
      senderName: 'Deleted user',
      senderAvatarUrl: null,
    });
    expect(next.messages[1]).toEqual(m2);

    // Accepted answer cleared; anonymous question remains anonymous and state intact
    expect(next.questions).toHaveLength(1);
    expect(next.questions[0].isAnonymous).toBe(true);
    expect(next.questions[0].author).toBeNull();
    expect(next.questions[0].voteCount).toBe(5);
    expect(next.questions[0].answerCount).toBe(2);
    expect(next.questions[0].acceptedAnswer).toEqual({
      messageId: 'm-1',
      body: m1.body,
      createdAt: m1.createdAt,
      senderUserId: null,
      senderName: 'Deleted user',
      senderAvatarUrl: null,
    });

    // No new status announcement
    expect(next.statusText).toBe(statusTextBefore);
    expect(next.statusLog).toBe(statusLogBefore);
  });

  it('handles repeated batches, unloaded IDs, and pre-snapshot queueing safely', () => {
    let state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: 'session-1',
      myUserId: fixtureUser.id,
      isLurking: false,
      initialMessages: [],
    });

    // Batch 1 arrives before snapshot with one loaded-to-be ID and one unloaded ID
    state = roomReducer(
      state,
      authorsClearedAction(fixturePublicRoom.id, ['m-1', 'm-unloaded']),
    );
    state = roomReducer(state, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: {
        ...fixtureSnapshot,
        messages: [
          makeMsg('m-1', { createdAt: '2026-12-20T10:01:00.000Z' }),
          makeMsg('m-2', { createdAt: '2026-12-20T10:02:00.000Z' }),
        ],
      },
      receivedAt: Date.now(),
    });

    expect(state.messages[0].senderName).toBe('Deleted user');
    expect(state.messages[0].senderUserId).toBeNull();
    expect(state.messages[0].senderAvatarUrl).toBeNull();
    expect(state.messages[1].senderName).toBe(fixtureOtherUser.displayName);

    // Repeating exact same batch is a no-op
    const repeated = roomReducer(
      state,
      authorsClearedAction(fixturePublicRoom.id, ['m-1', 'm-unloaded']),
    );
    expect(repeated).toBe(state);

    // Second batch adds m-2 and overlaps m-1
    const afterBatch2 = roomReducer(
      state,
      authorsClearedAction(fixturePublicRoom.id, ['m-1', 'm-2']),
    );
    expect(afterBatch2.messages[0].senderName).toBe('Deleted user');
    expect(afterBatch2.messages[1].senderName).toBe('Deleted user');
    expect(afterBatch2.messages[1].senderUserId).toBeNull();
    expect(afterBatch2.messages[1].senderAvatarUrl).toBeNull();
  });

  it('prevents stale history responses and return walks from restoring cleared names, and resets on exit', () => {
    let state = liveState({
      messages: [makeMsg('m-10', { createdAt: '2026-12-20T10:10:00.000Z' })],
    });

    // History load starts before event
    state = roomReducer(state, { type: 'OLDER_LOAD_START', before: 'm-10' });
    state = roomReducer(state, authorsClearedAction(fixturePublicRoom.id, ['m-old-1', 'm-walk-1']));

    // Stale history response arrives with old author fields
    state = roomReducer(state, {
      type: 'OLDER_LOAD_OK',
      before: 'm-10',
      messages: [
        makeMsg('m-old-1', { createdAt: '2026-12-20T10:01:00.000Z' }),
        makeMsg('m-old-2', {
          createdAt: '2026-12-20T10:02:00.000Z',
          senderUserId: UNRELATED_USER.id,
          senderName: UNRELATED_USER.displayName,
          senderAvatarUrl: UNRELATED_USER.avatarUrl,
        }),
      ],
      hasMore: false,
    });

    expect(state.messages[0]).toMatchObject({
      id: 'm-old-1',
      senderUserId: null,
      senderName: 'Deleted user',
      senderAvatarUrl: null,
    });
    expect(state.messages[1]).toMatchObject({
      id: 'm-old-2',
      senderUserId: UNRELATED_USER.id,
      senderName: UNRELATED_USER.displayName,
      senderAvatarUrl: UNRELATED_USER.avatarUrl,
    });

    // Return walk also cannot restore cleared names
    state = roomReducer(state, {
      type: 'RETURN_WALK_DONE',
      snapshotFirstId: 'm-10',
      pages: [makeMsg('m-walk-1', { createdAt: '2026-12-20T10:05:00.000Z' })],
      hasMore: false,
      failed: false,
    });
    expect(state.messages.find((m) => m.id === 'm-walk-1')).toMatchObject({
      senderUserId: null,
      senderName: 'Deleted user',
      senderAvatarUrl: null,
    });

    // Exit resets retained cleared IDs so a new stay does not inherit them
    state = roomReducer(state, { type: 'STAY_ENDED' });
    state = roomReducer(state, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: 'session-2',
      myUserId: fixtureUser.id,
      isLurking: false,
      initialMessages: [],
    });
    state = roomReducer(state, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: {
        ...fixtureSnapshot,
        sessionId: 'session-2',
        messages: [makeMsg('m-old-1', { createdAt: '2026-12-20T10:01:00.000Z' })],
      },
      receivedAt: Date.now(),
    });
    expect(state.messages[0].senderName).toBe(fixtureOtherUser.displayName);
  });
});

describe('Spec 060: room:authors-cleared rendered room UI (<StudyRoom />)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken('tok-060');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-060-2', user: fixtureUser },
      },
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': {
        status: 200,
        body: { ...fixtureJoinResponse, messages: [] },
      },
      'POST /api/rooms/room-1/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
    });
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
  });

  async function enterRoomWith(
    user: ReturnType<typeof userEvent.setup>,
    overrides: Partial<RoomSnapshot>,
  ) {
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user);
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({ ...fixtureSnapshot, ...overrides });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  it('clears chat message, avatar, and rendered accepted answer immediately without reload or scroll jump', async () => {
    const user = userEvent.setup();
    const mayaMsg = makeMsg('m-maya-1', {
      body: 'Topological sort needs in-degrees.',
      questionId: 'q-1',
      createdAt: '2026-12-20T10:01:00.000Z',
      reactions: [{ reaction: '👍', userId: fixtureUser.id, username: fixtureUser.username }],
    });
    const samMsg = makeMsg('m-sam-1', {
      body: 'Kahn algorithm is clean here.',
      createdAt: '2026-12-20T10:02:00.000Z',
      senderUserId: UNRELATED_USER.id,
      senderName: UNRELATED_USER.displayName,
      senderAvatarUrl: UNRELATED_USER.avatarUrl,
    });
    const anonQ = makeQ('q-1', {
      body: 'How do we order DAG prerequisites?',
      isAnonymous: true,
      author: null,
      answerCount: 1,
      acceptedAnswer: {
        messageId: 'm-maya-1',
        body: mayaMsg.body,
        createdAt: mayaMsg.createdAt,
        senderUserId: fixtureOtherUser.id,
        senderName: fixtureOtherUser.displayName,
        senderAvatarUrl: fixtureOtherUser.avatarUrl,
      },
    });

    await enterRoomWith(user, { messages: [mayaMsg, samMsg], questions: [anonQ] });

    const mayaRow = document.querySelector('[data-message-id="m-maya-1"]') as HTMLElement;
    const samRow = document.querySelector('[data-message-id="m-sam-1"]') as HTMLElement;
    expect(within(mayaRow).getByText('Maya Chen')).toBeInTheDocument();
    expect(mayaRow.querySelector('img')).toHaveAttribute('src', fixtureOtherUser.avatarUrl);
    expect(within(samRow).getByText('Sam Lee')).toBeInTheDocument();

    const chatAside = screen.getByText('Live Chat').closest('aside')!;
    const chatList = chatAside.querySelector('.overflow-y-auto') as HTMLElement;
    chatList.scrollTop = 120;

    await act(async () => {
      fakeSocket.trigger('room:authors-cleared', {
        roomId: fixturePublicRoom.id,
        messageIds: ['m-maya-1'],
      });
    });

    // Chat message updated without reload; avatar src removed; no profile link; text & reaction intact
    expect(within(mayaRow).getByText('Deleted user')).toBeInTheDocument();
    expect(within(mayaRow).queryByText('Maya Chen')).not.toBeInTheDocument();
    expect(mayaRow.querySelector('img')).not.toHaveAttribute('src');
    expect(mayaRow.querySelector('a[href*="/people/"]')).toBeNull();
    expect(within(mayaRow).getByText('Topological sort needs in-degrees.')).toBeInTheDocument();
    expect(within(mayaRow).getByRole('button', { name: /React with 👍 \(1\)/i })).toBeInTheDocument();
    expect(chatList.scrollTop).toBe(120);

    // Unrelated participant unchanged
    expect(within(samRow).getByText('Sam Lee')).toBeInTheDocument();
    expect(samRow.querySelector('img')).toHaveAttribute('src', UNRELATED_USER.avatarUrl);

    // Rendered accepted answer updated; anonymous question stays anonymous
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qCard = document.querySelector('[data-question-id="q-1"]') as HTMLElement;
    await user.click(within(qCard).getByRole('button', { name: /1 answer/i }));
    const accEl = qCard.querySelector('[data-answer-id="m-maya-1"]') as HTMLElement;
    expect(within(accEl).getByText('Deleted user')).toBeInTheDocument();
    expect(within(accEl).queryByText('Maya Chen')).not.toBeInTheDocument();
    expect(within(accEl).getByText('Topological sort needs in-degrees.')).toBeInTheDocument();
    expect(within(qCard).getByText('Anonymous')).toBeInTheDocument();
  });

  it('keeps stale in-flight older history cleared when room:authors-cleared arrives mid-request', async () => {
    const user = userEvent.setup();
    const t0 = Date.parse('2026-12-20T10:10:00.000Z');
    const fifty = Array.from({ length: 50 }, (_, i) =>
      makeMsg(`m-${i + 1}`, {
        createdAt: new Date(t0 + (i + 1) * 1000).toISOString(),
        senderUserId: UNRELATED_USER.id,
        senderName: UNRELATED_USER.displayName,
        senderAvatarUrl: UNRELATED_USER.avatarUrl,
      }),
    );

    let resolveOlder!: (res: StubResponse) => void;
    stub.setRoute('GET', '/api/rooms/room-1/messages?before=m-1', () => {
      return new Promise<StubResponse>((resolve) => {
        resolveOlder = resolve;
      });
    });

    await enterRoomWith(user, { messages: fifty });

    await user.click(screen.getByRole('button', { name: /Load older messages/i }));
    await waitFor(() => {
      expect(resolveOlder).toBeTypeOf('function');
    });

    // Event arrives while history request is still in flight
    await act(async () => {
      fakeSocket.trigger('room:authors-cleared', {
        roomId: fixturePublicRoom.id,
        messageIds: ['m-old-cleared'],
      });
    });

    // Stale history response resolves with the deleted user's old name & avatar
    await act(async () => {
      resolveOlder({
        status: 200,
        body: {
          ok: true,
          messages: [
            makeMsg('m-old-cleared', {
              body: 'Earlier note from deleted user.',
              createdAt: new Date(t0 - 2000).toISOString(),
            }),
          ],
          hasMore: false,
        },
      });
    });

    const olderRow = await waitFor(() => {
      const el = document.querySelector('[data-message-id="m-old-cleared"]') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    expect(within(olderRow).getByText('Deleted user')).toBeInTheDocument();
    expect(within(olderRow).queryByText('Maya Chen')).not.toBeInTheDocument();
    expect(olderRow.querySelector('img')).not.toHaveAttribute('src');
    expect(within(olderRow).getByText('Earlier note from deleted user.')).toBeInTheDocument();
  });
});
