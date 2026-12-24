import { describe, expect, it } from 'vitest';
import type { ChatMessage, Goal, Question, RoomSnapshot } from '@nexus/contracts';
import { afterStay, type StayEndCause } from '../../src/features/room/state/afterStay';
import { goalRows, toGoalPayload } from '../../src/features/room/state/goals';
import {
  answersOf,
  canAccept,
  canVote,
  openCount,
  sortQuestions,
} from '../../src/features/room/state/questions';
import {
  initialRoomState,
  roomReducer,
  type RoomAction,
  type RoomMessage,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import {
  fixtureOtherLiveParticipant,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';

const ROOM_ID = fixturePublicRoom.id;
const OTHER_ROOM_ID = 'room-other';
const ME = fixtureUser.id;
const OTHER = 'user-2';

function makeGoal(id: string, text: string, done = false): Goal {
  return { id, text, done };
}

function makeQuestion(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    body: `Question ${id}`,
    isAnonymous: false,
    author: { userId: OTHER, displayName: 'Maya Chen', avatarUrl: '' },
    createdAt: '2026-12-20T10:10:00.000Z',
    voteCount: 0,
    answerCount: 0,
    acceptedAnswer: null,
    ...overrides,
  };
}

function makeChatMsg(
  id: string,
  body: string,
  questionId: string | null = null,
  senderUserId = ME,
  clientMessageId: string | null = null,
): ChatMessage & { roomId: string; sessionId: string; messageType: 'text'; clientMessageId: string | null } {
  return {
    id,
    questionId,
    roomId: ROOM_ID,
    sessionId: 'session-1',
    body,
    createdAt: '2026-12-20T10:20:00.000Z',
    senderUserId,
    senderName: senderUserId === ME ? fixtureUser.displayName : 'Maya Chen',
    senderAvatarUrl: null,
    messageType: 'text',
    clientMessageId,
  };
}

function makeLiveState(overrides: Partial<RoomSnapshot> = {}): RoomState {
  const started = roomReducer(initialRoomState, {
    type: 'STAY_START',
    room: fixturePublicRoom,
    sessionId: 'session-1',
    myUserId: ME,
    isLurking: false,
  });
  return roomReducer(started, {
    type: 'SNAPSHOT_APPLIED',
    snapshot: { ...fixtureSnapshot, ...overrides },
    receivedAt: 1_700_000_000_000,
  });
}

describe('Spec 027: goals & questions reducer events', () => {
  const g1 = makeGoal('g-1', 'Finish BFS');
  const q1 = makeQuestion('q-1', { voteCount: 2 });

  const eventCases: Array<{
    name: string;
    initialOverrides?: Partial<RoomSnapshot>;
    action: RoomAction;
    otherRoomAction: RoomAction;
    assertApplied: (s: RoomState) => void;
  }> = [
    {
      name: 'goal:updated replaces user goal list',
      action: {
        type: 'EVENT_GOAL_UPDATED',
        payload: { roomId: ROOM_ID, userId: ME, goals: [g1] },
      },
      otherRoomAction: {
        type: 'EVENT_GOAL_UPDATED',
        payload: { roomId: OTHER_ROOM_ID, userId: ME, goals: [g1] },
      },
      assertApplied: (s) => {
        expect(s.goalsByUserId[ME]).toEqual([g1]);
      },
    },
    {
      name: 'question:updated adds or replaces question by id',
      action: {
        type: 'EVENT_QUESTION_UPDATED',
        payload: { roomId: ROOM_ID, question: q1 },
      },
      otherRoomAction: {
        type: 'EVENT_QUESTION_UPDATED',
        payload: { roomId: OTHER_ROOM_ID, question: q1 },
      },
      assertApplied: (s) => {
        expect(s.questions).toEqual([q1]);
      },
    },
    {
      name: 'question:mine replaces askedIds and votedIds',
      action: {
        type: 'EVENT_QUESTION_MINE',
        payload: { roomId: ROOM_ID, askedIds: ['q-1'], votedIds: ['q-2'] },
      },
      otherRoomAction: {
        type: 'EVENT_QUESTION_MINE',
        payload: { roomId: OTHER_ROOM_ID, askedIds: ['q-1'], votedIds: ['q-2'] },
      },
      assertApplied: (s) => {
        expect(s.askedIds).toEqual(['q-1']);
        expect(s.votedIds).toEqual(['q-2']);
      },
    },
    {
      name: 'session:ended clears goals, questions, askedIds, and votedIds',
      initialOverrides: {
        goals: [{ userId: ME, goals: [g1] }],
        questions: [q1],
        myQuestions: { askedIds: ['q-1'], votedIds: ['q-2'] },
      },
      action: {
        type: 'EVENT_SESSION_ENDED',
        payload: { roomId: ROOM_ID, sessionId: 'session-1' },
      },
      otherRoomAction: {
        type: 'EVENT_SESSION_ENDED',
        payload: { roomId: OTHER_ROOM_ID, sessionId: 'session-1' },
      },
      assertApplied: (s) => {
        expect(s.goalsByUserId).toEqual({});
        expect(s.questions).toEqual([]);
        expect(s.askedIds).toEqual([]);
        expect(s.votedIds).toEqual([]);
      },
    },
  ];

  it.each(eventCases)('$name: live, twice, queued, and ignored for another room', ({
    initialOverrides,
    action,
    otherRoomAction,
    assertApplied,
  }) => {
    // 1. Live
    const base = makeLiveState(initialOverrides);
    const once = roomReducer(base, action);
    assertApplied(once);

    // 2. Twice (idempotent)
    const twice = roomReducer(once, action);
    assertApplied(twice);

    // 3. Another room -> ignored
    const wrongRoom = roomReducer(base, otherRoomAction);
    expect(wrongRoom).toBe(base);

    // 4. Queued while reconnecting, applied after snapshot
    let reconnecting = roomReducer(base, { type: 'CONNECTION_DROPPED' });
    reconnecting = roomReducer(reconnecting, action);
    const afterSnap = roomReducer(reconnecting, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, ...initialOverrides },
      receivedAt: 1_700_000_001_000,
    });
    assertApplied(afterSnap);
  });

  it('queued session:ended for an older session is skipped along with goal/question events queued before it', () => {
    let s = makeLiveState({
      goals: [{ userId: ME, goals: [g1] }],
      questions: [q1],
      myQuestions: { askedIds: ['q-1'], votedIds: [] },
    });
    s = roomReducer(s, { type: 'CONNECTION_DROPPED' });

    // Stale events from session-1 queued before session:ended(session-1)
    const staleGoal = makeGoal('g-stale', 'Stale goal');
    const staleQ = makeQuestion('q-stale');
    s = roomReducer(s, {
      type: 'EVENT_GOAL_UPDATED',
      payload: { roomId: ROOM_ID, userId: ME, goals: [staleGoal] },
    });
    s = roomReducer(s, {
      type: 'EVENT_QUESTION_UPDATED',
      payload: { roomId: ROOM_ID, question: staleQ },
    });
    s = roomReducer(s, {
      type: 'EVENT_QUESTION_MINE',
      payload: { roomId: ROOM_ID, askedIds: ['q-stale'], votedIds: ['q-stale'] },
    });
    s = roomReducer(s, {
      type: 'EVENT_SESSION_ENDED',
      payload: { roomId: ROOM_ID, sessionId: 'session-1' },
    });

    // Fresh event from session-2 queued after session:ended(session-1)
    const freshQ = makeQuestion('q-fresh');
    s = roomReducer(s, {
      type: 'EVENT_QUESTION_UPDATED',
      payload: { roomId: ROOM_ID, question: freshQ },
    });

    // Snapshot arrives for session-2 with its own goal
    const snapGoal = makeGoal('g-snap-2', 'Session 2 goal');
    const afterSnap = roomReducer(s, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: {
        ...fixtureSnapshot,
        sessionId: 'session-2',
        goals: [{ userId: ME, goals: [snapGoal] }],
        questions: [],
        myQuestions: { askedIds: [], votedIds: [] },
      },
      receivedAt: 1_700_000_005_000,
    });

    expect(afterSnap.goalsByUserId[ME]).toEqual([snapGoal]);
    expect(afterSnap.questions).toEqual([freshQ]);
    expect(afterSnap.askedIds).toEqual([]);
    expect(afterSnap.votedIds).toEqual([]);
  });

  it('new session in snapshot replaces goals, questions, and myQuestions completely', () => {
    const s = makeLiveState({
      goals: [{ userId: ME, goals: [g1] }],
      questions: [q1],
      myQuestions: { askedIds: ['q-1'], votedIds: ['q-9'] },
    });

    const next = roomReducer(s, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: {
        ...fixtureSnapshot,
        sessionId: 'session-2',
        goals: [],
        questions: [],
        myQuestions: { askedIds: [], votedIds: [] },
      },
      receivedAt: 1_700_000_005_000,
    });

    expect(next.goalsByUserId).toEqual({});
    expect(next.questions).toEqual([]);
    expect(next.askedIds).toEqual([]);
    expect(next.votedIds).toEqual([]);
  });

  it('outbox settles by clientMessageId on chat:new, Retry keeps clientMessageId and questionId, and snapshot hides matching sending entry by body and questionId', () => {
    let s = makeLiveState();
    s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-chat', body: 'Same text', questionId: null });
    s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-ans', body: 'Same text', questionId: 'q-1' });

    // Incoming answer for q-1 with cid-ans confirms ONLY cid-ans, not cid-chat
    const ansMsg = makeChatMsg('srv-ans', 'Same text', 'q-1', ME, 'cid-ans');
    s = roomReducer(s, { type: 'EVENT_CHAT_NEW', payload: ansMsg });
    expect(s.outbox).toEqual([{ clientMessageId: 'cid-chat', body: 'Same text', questionId: null, state: 'sending' }]);

    // Enqueue answer for q-2, fail it, retry it -> clientMessageId and questionId are preserved
    s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-q2', body: 'Answer q2', questionId: 'q-2' });
    s = roomReducer(s, { type: 'OUTBOX_ACK_FAIL', clientMessageId: 'cid-q2', reason: 'Locked' });
    s = roomReducer(s, { type: 'OUTBOX_RETRY', clientMessageId: 'cid-q2' });
    expect(s.outbox.find((o) => o.clientMessageId === 'cid-q2')?.questionId).toBe('q-2');

    // Drop and reconnect: snapshot has 'Same text' for q-99 (different questionId) -> does NOT hide cid-chat
    s = roomReducer(s, { type: 'CONNECTION_DROPPED' });
    const otherQMsg = makeChatMsg('srv-q99', 'Same text', 'q-99', ME);
    const reconnected = roomReducer(s, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, messages: [{ ...otherQMsg, reactions: [] }] },
      receivedAt: 1_700_000_006_000,
    });
    const chatEntry = reconnected.outbox.find((o) => o.clientMessageId === 'cid-chat');
    expect(chatEntry).toMatchObject({ state: 'sending', questionId: null });
    expect(Boolean(chatEntry?.hidden)).toBe(false);
  });

  it('snapshot hides a pending answer matched by body and questionId only while keeping it sending', () => {
    let s = makeLiveState();
    s = roomReducer(s, {
      type: 'OUTBOX_ENQUEUE',
      clientMessageId: 'cid-q1',
      body: 'Shared answer body',
      questionId: 'q-1',
    });
    s = roomReducer(s, {
      type: 'OUTBOX_ENQUEUE',
      clientMessageId: 'cid-q2',
      body: 'Shared answer body',
      questionId: 'q-2',
    });

    s = roomReducer(s, { type: 'CONNECTION_DROPPED' });
    const confirmedQ1 = makeChatMsg('srv-q1', 'Shared answer body', 'q-1', ME);
    const reconnected = roomReducer(s, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, messages: [{ ...confirmedQ1, reactions: [] }] },
      receivedAt: 1_700_000_007_000,
    });

    expect(reconnected.outbox.find((o) => o.clientMessageId === 'cid-q1')).toMatchObject({
      state: 'sending',
      hidden: true,
      questionId: 'q-1',
    });
    const q2Entry = reconnected.outbox.find((o) => o.clientMessageId === 'cid-q2');
    expect(q2Entry).toMatchObject({ state: 'sending', questionId: 'q-2' });
    expect(Boolean(q2Entry?.hidden)).toBe(false);
  });
});

describe('Spec 027: pure helpers (goals, questions, afterStay)', () => {
  it('sortQuestions puts open before accepted, then more votes, then older', () => {
    const qAcceptedHigh = makeQuestion('a', {
      voteCount: 10,
      createdAt: '2026-12-20T10:00:00.000Z',
      acceptedAnswer: {
        messageId: 'm-1',
        body: 'Done',
        createdAt: '2026-12-20T10:05:00.000Z',
        senderUserId: ME,
        senderName: 'Alex Rivera',
        senderAvatarUrl: '',
      },
    });
    const qOpenLowOld = makeQuestion('b', { voteCount: 1, createdAt: '2026-12-20T10:01:00.000Z' });
    const qOpenHighNew = makeQuestion('c', { voteCount: 3, createdAt: '2026-12-20T10:05:00.000Z' });
    const qOpenHighOld = makeQuestion('d', { voteCount: 3, createdAt: '2026-12-20T10:02:00.000Z' });

    const sorted = sortQuestions([qAcceptedHigh, qOpenLowOld, qOpenHighNew, qOpenHighOld]);
    expect(sorted.map((q) => q.id)).toEqual(['d', 'c', 'b', 'a']);
    expect(openCount(sorted)).toBe(3);
  });

  it.each([
    { role: 'asker only', asked: ['q-1'], canControl: false, lurk: false, vote: false, accept: true },
    { role: 'controller only', asked: [], canControl: true, lurk: false, vote: true, accept: true },
    { role: 'asker and controller', asked: ['q-1'], canControl: true, lurk: false, vote: false, accept: true },
    { role: 'other member', asked: [], canControl: false, lurk: false, vote: true, accept: false },
    { role: 'viewer', asked: ['q-1'], canControl: true, lurk: true, vote: false, accept: false },
  ])('canVote and canAccept for $role', ({ asked, canControl, lurk, vote, accept }) => {
    expect(canVote('q-1', asked, lurk)).toBe(vote);
    expect(canAccept('q-1', asked, canControl, lurk)).toBe(accept);
  });

  it('answersOf excludes acceptedAnswer from list and counts it as shown', () => {
    const msgs: RoomMessage[] = [
      { ...makeChatMsg('m-1', 'First', 'q-1'), reactions: [] },
      { ...makeChatMsg('m-2', 'Second', 'q-1'), reactions: [] },
      { ...makeChatMsg('m-3', 'Other', null), reactions: [] },
    ];
    const accepted = {
      messageId: 'm-1',
      body: 'First',
      createdAt: '2026-12-20T10:20:00.000Z',
      senderUserId: ME,
      senderName: 'Alex Rivera',
      senderAvatarUrl: '',
    };
    const res = answersOf('q-1', msgs, accepted);
    expect(res.answers.map((m) => m.id)).toEqual(['m-2']);
    expect(res.loadedCount).toBe(2);
  });

  it('toGoalPayload handles kept, new, removed, empty, and vanished ids', () => {
    const payload = toGoalPayload(
      [
        { id: 'g-1', text: '  Keep me  ' },
        { id: 'g-gone', text: 'Vanished in another tab' },
        { text: '   ' },
        { text: 'Brand new' },
      ],
      new Set(['g-1']),
    );
    expect(payload).toEqual([
      { id: 'g-1', text: 'Keep me' },
      { text: 'Vanished in another tab' },
      { text: 'Brand new' },
    ]);
  });

  it('goalRows separates mine, present, and leftEarlier with seen name fallback', () => {
    const rows = goalRows(
      {
        [ME]: [makeGoal('g-me', 'My goal')],
        [OTHER]: [makeGoal('g-other', 'Maya goal')],
        'user-left-known': [makeGoal('g-lk', 'Known leaver goal')],
        'user-left-unknown': [makeGoal('g-lu', 'Unknown leaver goal')],
      },
      [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant],
      ME,
      { 'user-left-known': 'Sam Lee' },
    );
    expect(rows.mine).toHaveLength(1);
    expect(rows.leftEarlier).toEqual([
      { userId: 'user-left-known', name: 'Sam Lee', goals: [makeGoal('g-lk', 'Known leaver goal')] },
      {
        userId: 'user-left-unknown',
        name: 'Someone who left',
        goals: [makeGoal('g-lu', 'Unknown leaver goal')],
      },
    ]);
  });

  it.each<[StayEndCause, boolean, 'summary' | 'lobby']>([
    ['left', false, 'summary'],
    ['closed', false, 'summary'],
    ['left', true, 'lobby'],
    ['closed', true, 'lobby'],
    ['kicked', false, 'lobby'],
    ['banned', false, 'lobby'],
    ['join_refused', false, 'lobby'],
    ['handshake_refused', false, 'lobby'],
  ])('afterStay(%s, isLurking=%s) -> %s', (cause, isLurking, expected) => {
    expect(afterStay(cause, isLurking)).toBe(expected);
  });
});
