import { describe, expect, it } from 'vitest';
import type { LiveParticipant, PomodoroState, RoomSnapshot } from '@nexus/contracts';
import {
  formatCountdown,
  initialRoomState,
  roomReducer,
  selectCanControl,
  selectConnectedCount,
  selectIsHost,
  selectMe,
  selectOthers,
  selectVisibleCount,
  type RoomAction,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import {
  fixtureOtherLiveParticipant,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';

function makeLiveState(overrides: Partial<RoomSnapshot> = {}, receivedAt = fixtureSnapshot.serverTime): RoomState {
  const started = roomReducer(initialRoomState, {
    type: 'STAY_START',
    room: fixturePublicRoom,
    sessionId: 'session-1',
    myUserId: fixtureUser.id,
    isLurking: false,
  });
  return roomReducer(started, {
    type: 'SNAPSHOT_APPLIED',
    snapshot: { ...fixtureSnapshot, ...overrides },
    receivedAt,
  });
}

function makeParticipant(userId: string, overrides: Partial<LiveParticipant> = {}): LiveParticipant {
  return {
    userId,
    username: `u_${userId}`,
    displayName: `User ${userId}`,
    avatarUrl: null,
    headline: null,
    level: 1,
    role: 'member',
    connected: true,
    socketId: `sock-${userId}`,
    isMicOn: false,
    isCameraOn: false,
    isScreenSharing: false,
    status: 'reading',
    ...overrides,
  };
}

function makeMsg(id: string, createdAt: string, body = `Body ${id}`) {
  return {
    id,
    questionId: null,
    body,
    messageType: 'text' as const,
    createdAt,
    senderUserId: 'user-2',
    senderName: 'Maya Chen',
    senderAvatarUrl: null,
    reactions: [] as { reaction: string; userId: string; username: string }[],
  };
}

describe('features/room/state/roomReducer', () => {
  const roomId = fixturePublicRoom.id;
  const otherRoomId = 'room-other';

  const liveEventCases: Array<{
    name: string;
    action: RoomAction;
    otherRoomAction: RoomAction;
    assertApplied: (s: RoomState) => void;
  }> = [
    {
      name: 'participant:joined',
      action: {
        type: 'EVENT_PARTICIPANT_JOINED',
        payload: { roomId, participant: makeParticipant('user-3') },
      },
      otherRoomAction: {
        type: 'EVENT_PARTICIPANT_JOINED',
        payload: { roomId: otherRoomId, participant: makeParticipant('user-3') },
      },
      assertApplied: (s) => {
        expect(s.participants.find((p) => p.userId === 'user-3')?.displayName).toBe('User user-3');
      },
    },
    {
      name: 'participant:updated',
      action: {
        type: 'EVENT_PARTICIPANT_UPDATED',
        payload: {
          roomId,
          participant: { ...fixtureOtherLiveParticipant, status: 'stuck', isMicOn: false },
        },
      },
      otherRoomAction: {
        type: 'EVENT_PARTICIPANT_UPDATED',
        payload: {
          roomId: otherRoomId,
          participant: { ...fixtureOtherLiveParticipant, status: 'stuck', isMicOn: false },
        },
      },
      assertApplied: (s) => {
        const maya = s.participants.find((p) => p.userId === fixtureOtherLiveParticipant.userId);
        expect(maya?.status).toBe('stuck');
        expect(maya?.isMicOn).toBe(false);
      },
    },
    {
      name: 'participant:left',
      action: {
        type: 'EVENT_PARTICIPANT_LEFT',
        payload: { roomId, userId: fixtureOtherLiveParticipant.userId },
      },
      otherRoomAction: {
        type: 'EVENT_PARTICIPANT_LEFT',
        payload: { roomId: otherRoomId, userId: fixtureOtherLiveParticipant.userId },
      },
      assertApplied: (s) => {
        expect(s.participants.some((p) => p.userId === fixtureOtherLiveParticipant.userId)).toBe(false);
      },
    },
    {
      name: 'room:phase:changed',
      action: { type: 'EVENT_PHASE_CHANGED', payload: { roomId, phase: 'SOLUTION' } },
      otherRoomAction: { type: 'EVENT_PHASE_CHANGED', payload: { roomId: otherRoomId, phase: 'SOLUTION' } },
      assertApplied: (s) => {
        expect(s.phase).toBe('SOLUTION');
      },
    },
    {
      name: 'room:controller',
      action: { type: 'EVENT_CONTROLLER_CHANGED', payload: { roomId, controllerUserId: 'user-2' } },
      otherRoomAction: { type: 'EVENT_CONTROLLER_CHANGED', payload: { roomId: otherRoomId, controllerUserId: 'user-2' } },
      assertApplied: (s) => {
        expect(s.controllerUserId).toBe('user-2');
      },
    },
    {
      name: 'pomodoro:sync',
      action: {
        type: 'EVENT_POMODORO_SYNC',
        payload: {
          roomId,
          cycleType: 'focus',
          status: 'running',
          endsAt: fixtureSnapshot.serverTime + 60_000,
          remainingMs: null,
        },
      },
      otherRoomAction: {
        type: 'EVENT_POMODORO_SYNC',
        payload: {
          roomId: otherRoomId,
          cycleType: 'focus',
          status: 'running',
          endsAt: fixtureSnapshot.serverTime + 60_000,
          remainingMs: null,
        },
      },
      assertApplied: (s) => {
        expect(s.timer?.cycleType).toBe('focus');
        expect(s.timer?.status).toBe('running');
      },
    },
    {
      name: 'pomodoro:ended',
      action: { type: 'EVENT_POMODORO_ENDED', payload: { roomId } },
      otherRoomAction: { type: 'EVENT_POMODORO_ENDED', payload: { roomId: otherRoomId } },
      assertApplied: (s) => {
        expect(s.timer).toBeNull();
        // timer texts are announced by the provider; the reducer leaves statusText alone
        expect(s.statusText).toBe(makeLiveState().statusText);
      },
    },
    {
      name: 'chat:new',
      action: {
        type: 'EVENT_CHAT_NEW',
        payload: {
          id: '3f1c7a90-4b2e-4f1a-8c3d-9e2b1a0c4d5e',
          questionId: null,
          roomId,
          sessionId: 'session-1',
          body: 'Server UUID message',
          createdAt: '2026-12-20T10:12:00.000Z',
          senderUserId: 'user-2',
          senderName: 'Maya Chen',
          senderAvatarUrl: null,
          messageType: 'text',
        },
      },
      otherRoomAction: {
        type: 'EVENT_CHAT_NEW',
        payload: {
          id: '3f1c7a90-4b2e-4f1a-8c3d-9e2b1a0c4d5e',
          questionId: null,
          roomId: otherRoomId,
          sessionId: 'session-1',
          body: 'Wrong room message',
          createdAt: '2026-12-20T10:12:00.000Z',
          senderUserId: 'user-2',
          senderName: 'Maya Chen',
          senderAvatarUrl: null,
          messageType: 'text',
        },
      },
      assertApplied: (s) => {
        const matches = s.messages.filter((m) => m.id === '3f1c7a90-4b2e-4f1a-8c3d-9e2b1a0c4d5e');
        expect(matches).toHaveLength(1);
        expect(matches[0].body).toBe('Server UUID message');
      },
    },
    {
      name: 'reaction:new',
      action: {
        type: 'EVENT_REACTION_NEW',
        payload: {
          roomId,
          messageId: 'msg-hist-1',
          reaction: '👍',
          userId: 'user-1',
          username: 'alexrivera',
        },
      },
      otherRoomAction: {
        type: 'EVENT_REACTION_NEW',
        payload: {
          roomId: otherRoomId,
          messageId: 'msg-hist-1',
          reaction: '👍',
          userId: 'user-1',
          username: 'alexrivera',
        },
      },
      assertApplied: (s) => {
        const msg = s.messages.find((m) => m.id === 'msg-hist-1');
        expect(msg?.reactions).toEqual([{ reaction: '👍', userId: 'user-1', username: 'alexrivera' }]);
      },
    },
    {
      name: 'reaction:removed',
      action: {
        type: 'EVENT_REACTION_REMOVED',
        payload: {
          roomId,
          messageId: 'msg-hist-1',
          reaction: '👍',
          userId: 'user-1',
        },
      },
      otherRoomAction: {
        type: 'EVENT_REACTION_REMOVED',
        payload: {
          roomId: otherRoomId,
          messageId: 'msg-hist-1',
          reaction: '👍',
          userId: 'user-1',
        },
      },
      assertApplied: (s) => {
        const msg = s.messages.find((m) => m.id === 'msg-hist-1');
        expect(msg?.reactions).toEqual([]);
      },
    },
  ];

  it.each(liveEventCases)(
    'applies $name on a live state, is idempotent when applied twice, and ignores another roomId',
    ({ action, otherRoomAction, assertApplied }) => {
      let base = makeLiveState({
        timer: {
          roomId,
          cycleType: 'focus',
          status: 'running',
          endsAt: fixtureSnapshot.serverTime + 60_000,
          remainingMs: null,
        },
      });
      if (action.type === 'EVENT_REACTION_REMOVED') {
        base = roomReducer(base, {
          type: 'EVENT_REACTION_NEW',
          payload: {
            roomId,
            messageId: 'msg-hist-1',
            reaction: '👍',
            userId: 'user-1',
            username: 'alexrivera',
          },
        });
      }

      // Ignored for another room
      const ignored = roomReducer(base, otherRoomAction);
      expect(ignored).toEqual(base);

      // Applied once
      const once = roomReducer(base, action);
      assertApplied(once);

      // Applied twice in a row -> idempotent
      const twice = roomReducer(once, action);
      expect(twice).toEqual(once);
    },
  );

  it.each(liveEventCases)(
    'queues $name while not live and applies it after SNAPSHOT_APPLIED',
    ({ action, assertApplied }) => {
      let state = roomReducer(initialRoomState, {
        type: 'STAY_START',
        room: fixturePublicRoom,
        sessionId: 'session-1',
        myUserId: fixtureUser.id,
        isLurking: false,
      });

      const snapshot: RoomSnapshot = {
        ...fixtureSnapshot,
        timer:
          action.type === 'EVENT_POMODORO_ENDED'
            ? {
                roomId,
                cycleType: 'focus',
                status: 'running',
                endsAt: fixtureSnapshot.serverTime + 60_000,
                remainingMs: null,
              }
            : null,
        messages:
          action.type === 'EVENT_REACTION_REMOVED'
            ? [
                {
                  ...fixtureSnapshot.messages[0],
                  reactions: [{ reaction: '👍', userId: 'user-1', username: 'alexrivera' }],
                },
              ]
            : fixtureSnapshot.messages,
      };

      state = roomReducer(state, action);
      expect(state.connection).toBe('joining');
      expect(state.eventQueue).toHaveLength(1);

      state = roomReducer(state, {
        type: 'SNAPSHOT_APPLIED',
        snapshot,
        receivedAt: fixtureSnapshot.serverTime,
      });
      expect(state.connection).toBe('live');
      expect(state.eventQueue).toHaveLength(0);
      assertApplied(state);
    },
  );

  it('clears the queue on JOIN_ATTEMPT_START', () => {
    let state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: 'session-1',
      myUserId: fixtureUser.id,
      isLurking: false,
    });
    state = roomReducer(state, {
      type: 'EVENT_PHASE_CHANGED',
      payload: { roomId, phase: 'SOLUTION' },
    });
    expect(state.eventQueue).toHaveLength(1);

    state = roomReducer(state, { type: 'JOIN_ATTEMPT_START' });
    expect(state.eventQueue).toHaveLength(0);
  });

  it('replays join and leave of one person in the queue in arrival order', () => {
    let state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: 'session-1',
      myUserId: fixtureUser.id,
      isLurking: false,
    });

    state = roomReducer(state, {
      type: 'EVENT_PARTICIPANT_JOINED',
      payload: { roomId, participant: makeParticipant('user-9') },
    });
    state = roomReducer(state, {
      type: 'EVENT_PARTICIPANT_LEFT',
      payload: { roomId, userId: 'user-9' },
    });

    state = roomReducer(state, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: fixtureSnapshot,
      receivedAt: fixtureSnapshot.serverTime,
    });

    expect(state.participants.some((p) => p.userId === 'user-9')).toBe(false);
  });

  it('never queues room:closed or member:removed and ends the stay at once', () => {
    const joining = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: 'session-1',
      myUserId: fixtureUser.id,
      isLurking: false,
    });

    const closed = roomReducer(joining, {
      type: 'EVENT_ROOM_CLOSED',
      payload: { roomId, closedByUserId: 'user-1', message: 'Host closed.' },
    });
    expect(closed.room).toBeNull();
    expect(closed.connection).toBe('idle');
    expect(closed.endedReason).toEqual({ kind: 'closed', message: 'Host closed.' });

    const kicked = roomReducer(joining, {
      type: 'EVENT_MEMBER_REMOVED',
      payload: { roomId, userId: fixtureUser.id, reason: 'kicked' },
    });
    expect(kicked.room).toBeNull();
    expect(kicked.connection).toBe('idle');
    expect(kicked.endedReason?.kind).toBe('removed');
    expect(kicked.endedReason?.message).toBe(
      'You were removed from this room. You can join it again.',
    );

    const banned = roomReducer(joining, {
      type: 'EVENT_MEMBER_REMOVED',
      payload: { roomId, userId: fixtureUser.id, reason: 'banned' },
    });
    expect(banned.endedReason?.message).toBe('You are banned from this room.');
  });

  it('updates my own entry from another tab and excludes self from selectOthers', () => {
    let state = makeLiveState();
    expect(selectMe(state)?.status).toBe('reading');
    expect(selectOthers(state).every((p) => p.userId !== fixtureUser.id)).toBe(true);

    state = roomReducer(state, {
      type: 'EVENT_PARTICIPANT_UPDATED',
      payload: {
        roomId,
        participant: { ...fixtureSelfLiveParticipant, socketId: 'sock-tab-2', status: 'stuck' },
      },
    });

    expect(selectMe(state)?.status).toBe('stuck');
    expect(selectOthers(state).some((p) => p.userId === fixtureUser.id)).toBe(false);
    expect(state.participants.filter((p) => p.userId === fixtureUser.id)).toHaveLength(1);
  });

  it('keeps connected: false participant tile and counts connected vs visible accurately', () => {
    let state = makeLiveState();
    expect(selectConnectedCount(state)).toBe(2);
    expect(selectVisibleCount(state)).toBe(2);

    state = roomReducer(state, {
      type: 'EVENT_PARTICIPANT_UPDATED',
      payload: {
        roomId,
        participant: {
          ...fixtureOtherLiveParticipant,
          connected: false,
          socketId: null,
          isMicOn: false,
          isCameraOn: false,
          status: 'reading',
        },
      },
    });

    expect(selectOthers(state)).toHaveLength(1);
    expect(selectOthers(state)[0].connected).toBe(false);
    expect(selectVisibleCount(state)).toBe(2);
    expect(selectConnectedCount(state)).toBe(1);
  });

  describe('message merge on reconnect', () => {
    it('overlap with fewer than 50: snapshot is the whole chat and replaces the list', () => {
      let state = makeLiveState({
        messages: [
          makeMsg('m1', '2026-12-20T10:01:00.000Z'),
          makeMsg('m2', '2026-12-20T10:02:00.000Z'),
          makeMsg('m3', '2026-12-20T10:03:00.000Z'),
        ],
      });
      state = roomReducer(state, { type: 'CONNECTION_DROPPED' });
      state = roomReducer(state, {
        type: 'SNAPSHOT_APPLIED',
        snapshot: {
          ...fixtureSnapshot,
          messages: [
            makeMsg('m2', '2026-12-20T10:02:00.000Z'),
            makeMsg('m3', '2026-12-20T10:03:00.000Z'),
            makeMsg('m4', '2026-12-20T10:04:00.000Z'),
          ],
        },
        receivedAt: fixtureSnapshot.serverTime,
      });
      expect(state.messages.map((m) => m.id)).toEqual(['m2', 'm3', 'm4']);
    });

    it('no overlap with fewer than 50: snapshot is the whole chat and replaces the list', () => {
      let state = makeLiveState({
        messages: [
          makeMsg('m1', '2026-12-20T10:01:00.000Z'),
          makeMsg('m2', '2026-12-20T10:02:00.000Z'),
        ],
      });
      state = roomReducer(state, { type: 'CONNECTION_DROPPED' });
      state = roomReducer(state, {
        type: 'SNAPSHOT_APPLIED',
        snapshot: {
          ...fixtureSnapshot,
          messages: [
            makeMsg('m3', '2026-12-20T10:03:00.000Z'),
            makeMsg('m4', '2026-12-20T10:04:00.000Z'),
          ],
        },
        receivedAt: fixtureSnapshot.serverTime,
      });
      expect(state.messages.map((m) => m.id)).toEqual(['m3', 'm4']);
    });

    it('no overlap with 50: keeps only the snapshot messages so no gap is hidden', () => {
      let state = makeLiveState({
        messages: [
          makeMsg('old-1', '2026-12-20T09:00:00.000Z'),
          makeMsg('old-2', '2026-12-20T09:01:00.000Z'),
        ],
      });
      const fifty = Array.from({ length: 50 }, (_, i) =>
        makeMsg(`snap-${i + 1}`, new Date(Date.parse('2026-12-20T10:00:00.000Z') + i * 1000).toISOString()),
      );
      state = roomReducer(state, { type: 'CONNECTION_DROPPED' });
      state = roomReducer(state, {
        type: 'SNAPSHOT_APPLIED',
        snapshot: { ...fixtureSnapshot, messages: fifty },
        receivedAt: fixtureSnapshot.serverTime,
      });
      expect(state.messages).toHaveLength(50);
      expect(state.messages[0].id).toBe('snap-1');
      expect(state.messages[49].id).toBe('snap-50');
    });

    it('same id: does not duplicate messages when snapshot repeats known ids', () => {
      let state = makeLiveState({
        messages: [
          makeMsg('m1', '2026-12-20T10:01:00.000Z'),
          makeMsg('m2', '2026-12-20T10:02:00.000Z'),
        ],
      });
      state = roomReducer(state, { type: 'CONNECTION_DROPPED' });
      state = roomReducer(state, {
        type: 'SNAPSHOT_APPLIED',
        snapshot: {
          ...fixtureSnapshot,
          messages: [
            makeMsg('m1', '2026-12-20T10:01:00.000Z'),
            makeMsg('m2', '2026-12-20T10:02:00.000Z'),
          ],
        },
        receivedAt: fixtureSnapshot.serverTime,
      });
      expect(state.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    });
  });

  it('sets statusText on return for same sessionId vs new sessionId', () => {
    let state = makeLiveState({ sessionId: 'session-1' });
    state = roomReducer(state, { type: 'CONNECTION_DROPPED' });
    const same = roomReducer(state, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, sessionId: 'session-1' },
      receivedAt: fixtureSnapshot.serverTime,
    });
    expect(same.statusText).toBe('You are back in the room.');

    const droppedAgain = roomReducer(same, { type: 'CONNECTION_DROPPED' });
    const changed = roomReducer(droppedAgain, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, sessionId: 'session-2' },
      receivedAt: fixtureSnapshot.serverTime,
    });
    expect(changed.sessionId).toBe('session-2');
    expect(changed.statusText).toBe(
      'The last session ended while you were away. You are in a new one.',
    );
  });

  it('updates selectCanControl on room:controller while keeping selectIsHost tied to hostUserId', () => {
    let state = makeLiveState({ controllerUserId: 'user-1' });
    expect(selectCanControl(state)).toBe(true);
    expect(selectIsHost(state)).toBe(true);

    state = roomReducer(state, {
      type: 'EVENT_CONTROLLER_CHANGED',
      payload: { roomId, controllerUserId: 'user-2' },
    });
    expect(selectCanControl(state)).toBe(false);
    expect(selectIsHost(state)).toBe(true);

    state = roomReducer(state, {
      type: 'EVENT_CONTROLLER_CHANGED',
      payload: { roomId, controllerUserId: 'user-1' },
    });
    expect(selectCanControl(state)).toBe(true);
  });

  describe('clock offset and countdown', () => {
    const serverTime = Date.parse('2026-12-20T10:10:00.000Z');
    const runningTimer: PomodoroState = {
      roomId,
      cycleType: 'focus',
      status: 'running',
      endsAt: serverTime + 90_000, // 01:30 left on server
      remainingMs: null,
    };

    it('adjusts countdown when local clock is 5 minutes fast', () => {
      const localNow = serverTime + 5 * 60_000;
      const state = makeLiveState({ serverTime, timer: runningTimer }, localNow);
      expect(state.clockOffsetMs).toBe(-5 * 60_000);
      expect(formatCountdown(state.timer, localNow, state.clockOffsetMs)).toBe('01:30');
    });

    it('adjusts countdown when local clock is 5 minutes slow', () => {
      const localNow = serverTime - 5 * 60_000;
      const state = makeLiveState({ serverTime, timer: runningTimer }, localNow);
      expect(state.clockOffsetMs).toBe(5 * 60_000);
      expect(formatCountdown(state.timer, localNow, state.clockOffsetMs)).toBe('01:30');
    });

    it('uses remainingMs for a paused timer regardless of clock offset', () => {
      const paused: PomodoroState = {
        roomId,
        cycleType: 'short_break',
        status: 'paused',
        endsAt: null,
        remainingMs: 125_000,
      };
      expect(formatCountdown(paused, serverTime + 999_999, -5 * 60_000)).toBe('02:05');
    });

    it('clamps past endsAt to 00:00 and stays there until pomodoro:ended', () => {
      const state = makeLiveState({ serverTime, timer: runningTimer }, serverTime);
      expect(formatCountdown(state.timer, serverTime + 200_000, state.clockOffsetMs)).toBe('00:00');
      expect(state.timer).not.toBeNull();
    });
  });
});
