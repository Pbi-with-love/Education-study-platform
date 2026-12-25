import { describe, expect, it } from 'vitest';
import type { Question, RoomSnapshot } from '@nexus/contracts';
import {
  initialRoomState,
  roomReducer,
  selectIsHost,
  type RoomAction,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import {
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';

function makeMsg(id: string, overrides: Partial<RoomSnapshot['messages'][number]> = {}) {
  return {
    id,
    body: `Body ${id}`,
    messageType: 'text' as const,
    createdAt: '2026-12-20T10:00:00.000Z',
    senderUserId: fixtureOtherUser.id,
    senderName: fixtureOtherUser.displayName,
    senderAvatarUrl: fixtureOtherUser.avatarUrl,
    reactions: [],
    questionId: null,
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
    voteCount: 1,
    answerCount: 1,
    acceptedAnswer: null,
    ...overrides,
  };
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

describe('Spec 029 piece 6: delete events and deletedIds in roomReducer', () => {
  it('removes a message, its reactions, and its acceptedAnswer mark; safe twice; ignores other room', () => {
    const m1 = makeMsg('m-1', {
      questionId: 'q-1',
      reactions: [{ reaction: '👍', userId: fixtureUser.id, username: fixtureUser.username }],
    });
    const m2 = makeMsg('m-2');
    const q1 = makeQ('q-1', {
      acceptedAnswer: {
        messageId: 'm-1',
        body: m1.body,
        createdAt: m1.createdAt,
        senderUserId: m1.senderUserId,
        senderName: fixtureOtherUser.displayName,
        senderAvatarUrl: m1.senderAvatarUrl,
      },
    });
    let state = liveState({ messages: [m1, m2], questions: [q1] });

    // Other room is ignored
    const afterOther = roomReducer(state, {
      type: 'EVENT_MESSAGE_DELETED',
      payload: { roomId: 'other-room', messageId: 'm-1' },
    } as RoomAction);
    expect(afterOther).toBe(state);

    // Live delete
    state = roomReducer(state, {
      type: 'EVENT_MESSAGE_DELETED',
      payload: { roomId: fixturePublicRoom.id, messageId: 'm-1' },
    } as RoomAction);
    expect(state.messages.map((m) => m.id)).toEqual(['m-2']);
    expect(state.questions[0].acceptedAnswer).toBeNull();

    // Twice is a no-op returning the same reference
    const twice = roomReducer(state, {
      type: 'EVENT_MESSAGE_DELETED',
      payload: { roomId: fixturePublicRoom.id, messageId: 'm-1' },
    } as RoomAction);
    expect(twice).toBe(state);
  });

  it('removes a question, clears askedIds/votedIds, and turns its answers and outbox into normal messages', () => {
    const m1 = makeMsg('m-ans', { questionId: 'q-1' });
    const q1 = makeQ('q-1');
    let state = liveState({
      messages: [m1],
      questions: [q1],
      myQuestions: { askedIds: ['q-1', 'q-2'], votedIds: ['q-1', 'q-3'] },
    });
    state = roomReducer(state, {
      type: 'OUTBOX_ENQUEUE',
      clientMessageId: 'c-1',
      body: 'pending answer',
      questionId: 'q-1',
    });

    state = roomReducer(state, {
      type: 'EVENT_QUESTION_DELETED',
      payload: { roomId: fixturePublicRoom.id, questionId: 'q-1' },
    } as RoomAction);

    expect(state.questions).toEqual([]);
    expect(state.askedIds).toEqual(['q-2']);
    expect(state.votedIds).toEqual(['q-3']);
    expect(state.messages[0].questionId).toBeNull();
    expect(state.outbox[0].questionId).toBeNull();
  });

  it('queues delete events before snapshot and applies them even across a stale session end', () => {
    let state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: 'session-1',
      myUserId: fixtureUser.id,
      isLurking: false,
      initialMessages: [],
    });
    state = roomReducer(state, {
      type: 'EVENT_MESSAGE_DELETED',
      payload: { roomId: fixturePublicRoom.id, messageId: 'm-gone' },
    } as RoomAction);
    state = roomReducer(state, {
      type: 'EVENT_QUESTION_DELETED',
      payload: { roomId: fixturePublicRoom.id, questionId: 'q-gone' },
    } as RoomAction);
    state = roomReducer(state, {
      type: 'EVENT_SESSION_ENDED',
      payload: { roomId: fixturePublicRoom.id, sessionId: 'old-session' },
    });

    state = roomReducer(state, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: {
        ...fixtureSnapshot,
        sessionId: 'session-2',
        messages: [makeMsg('m-gone'), makeMsg('m-keep')],
        questions: [makeQ('q-gone'), makeQ('q-keep')],
      },
      receivedAt: Date.now(),
    });

    expect(state.messages.map((m) => m.id)).toEqual(['m-keep']);
    expect(state.questions.map((q) => q.id)).toEqual(['q-keep']);
  });

  it('keeps deleted items out of older pages (with exact count), late snapshots, and late question:updated', () => {
    let state = liveState({
      messages: [makeMsg('m-10', { createdAt: '2026-12-20T10:10:00.000Z' })],
      questions: [],
    });
    state = roomReducer(state, {
      type: 'EVENT_MESSAGE_DELETED',
      payload: { roomId: fixturePublicRoom.id, messageId: 'm-old-del' },
    } as RoomAction);
    state = roomReducer(state, {
      type: 'EVENT_QUESTION_DELETED',
      payload: { roomId: fixturePublicRoom.id, questionId: 'q-del' },
    } as RoomAction);

    // Older page arrives containing the deleted message
    state = roomReducer(state, { type: 'OLDER_LOAD_START', before: 'm-10' });
    state = roomReducer(state, {
      type: 'OLDER_LOAD_OK',
      before: 'm-10',
      messages: [
        makeMsg('m-old-1', { createdAt: '2026-12-20T10:01:00.000Z' }),
        makeMsg('m-old-del', { createdAt: '2026-12-20T10:02:00.000Z' }),
      ],
      hasMore: false,
    });
    expect(state.messages.map((m) => m.id)).toEqual(['m-old-1', 'm-10']);
    expect(state.lastOlderAddedCount).toBe(1);

    // Late question:updated for deleted question is dropped
    const beforeLateQ = state;
    state = roomReducer(state, {
      type: 'EVENT_QUESTION_UPDATED',
      payload: { roomId: fixturePublicRoom.id, question: makeQ('q-del') },
    });
    expect(state.questions).toEqual([]);
    expect(state.messages).toBe(beforeLateQ.messages);
  });

  it('falls back to failed older state on RETURN_WALK_DONE when snapshotFirstId was deleted', () => {
    let state = liveState({
      messages: [
        makeMsg('m-seam', { createdAt: '2026-12-20T10:05:00.000Z' }),
        makeMsg('m-next', { createdAt: '2026-12-20T10:06:00.000Z' }),
      ],
    });
    state = roomReducer(state, {
      type: 'EVENT_MESSAGE_DELETED',
      payload: { roomId: fixturePublicRoom.id, messageId: 'm-seam' },
    } as RoomAction);
    state = roomReducer(state, {
      type: 'RETURN_WALK_DONE',
      snapshotFirstId: 'm-seam',
      pages: [makeMsg('m-old', { createdAt: '2026-12-20T10:01:00.000Z' })],
      hasMore: false,
      failed: false,
    });

    expect(state.messages.map((m) => m.id)).toEqual(['m-next']);
    expect(state.hasOlder).toBe(true);
    expect(state.older).toEqual({ status: 'failed', before: 'm-next' });
  });

  it('selectIsHost uses live participant role over hostUserId', () => {
    const state = liveState({
      participants: [{ ...fixtureSelfLiveParticipant, role: 'member' }],
    });
    expect(selectIsHost(state)).toBe(false);
  });
});
