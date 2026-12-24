import { describe, expect, it } from 'vitest';
import type { ChatMessage, RoomSnapshot } from '@nexus/contracts';
import {
  initialRoomState,
  roomReducer,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import { fixturePublicRoom, fixtureSnapshot, fixtureUser } from '../helpers/fixtures';

const ME = fixtureUser.id;
const OTHER = 'user-2';
const ROOM_ID = fixturePublicRoom.id;
const SESSION_ID = 'session-1';

function makeChatMsg(id: string, body: string, senderUserId = ME): ChatMessage & {
  roomId: string;
  sessionId: string;
  messageType: 'text';
} {
  return {
    id,
    questionId: null,
    roomId: ROOM_ID,
    sessionId: SESSION_ID,
    body,
    createdAt: '2026-12-20T10:20:00.000Z',
    senderUserId,
    senderName: senderUserId === ME ? fixtureUser.displayName : 'Maya Chen',
    senderAvatarUrl: null,
    messageType: 'text',
  };
}

function makeLiveState(initialMessages: ChatMessage[] = []): RoomState {
  let s = roomReducer(initialRoomState, {
    type: 'STAY_START',
    room: fixturePublicRoom,
    sessionId: SESSION_ID,
    myUserId: ME,
    isLurking: false,
    initialMessages,
  });
  const snap: RoomSnapshot = {
    ...fixtureSnapshot,
    messages: initialMessages.map((m) => ({ ...m, reactions: [] })),
  };
  s = roomReducer(s, { type: 'SNAPSHOT_APPLIED', snapshot: snap, receivedAt: 1_700_000_000_000 });
  return s;
}

const run = roomReducer;

describe('features/room/state outbox (roomReducer)', () => {
  it.each([
    {
      name: 'ack before chat:new confirms pending message and shows it once',
      runCase: () => {
        const msg = makeChatMsg('srv-1', 'Hello world');
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'Hello world' });
        expect(s.outbox).toEqual([{ localId: 'loc-1', body: 'Hello world', state: 'sending' }]);

        s = run(s, { type: 'OUTBOX_ACK_OK', localId: 'loc-1', message: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'Hello world')).toHaveLength(1);

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'Hello world')).toHaveLength(1);
      },
    },
    {
      name: 'ack after chat:new confirms pending message and shows it once',
      runCase: () => {
        const msg = makeChatMsg('srv-2', 'Fast broadcast');
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'Fast broadcast' });

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'Fast broadcast')).toHaveLength(1);

        s = run(s, { type: 'OUTBOX_ACK_OK', localId: 'loc-1', message: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'Fast broadcast')).toHaveLength(1);
      },
    },
    {
      name: 'two pending with the same body confirm oldest pending first',
      runCase: () => {
        const msg1 = makeChatMsg('srv-a', 'ping');
        const msg2 = makeChatMsg('srv-b', 'ping');
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'ping' });
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-2', body: 'ping' });

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: msg1 });
        expect(s.outbox).toEqual([{ localId: 'loc-2', body: 'ping', state: 'sending' }]);
        expect(s.messages.filter((m) => m.body === 'ping')).toHaveLength(1);

        // Late ack for loc-1 must not touch loc-2
        s = run(s, { type: 'OUTBOX_ACK_OK', localId: 'loc-1', message: msg1 });
        expect(s.outbox).toEqual([{ localId: 'loc-2', body: 'ping', state: 'sending' }]);

        // Now second message confirms
        s = run(s, { type: 'OUTBOX_ACK_OK', localId: 'loc-2', message: msg2 });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'ping')).toHaveLength(2);
      },
    },
    {
      name: 'same body from another person does not confirm my pending message',
      runCase: () => {
        const otherMsg = makeChatMsg('srv-other', 'same text', OTHER);
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'same text' });

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: otherMsg });
        expect(s.outbox).toEqual([{ localId: 'loc-1', body: 'same text', state: 'sending' }]);
        expect(s.messages.some((m) => m.id === 'srv-other')).toBe(true);
      },
    },
    {
      name: 'refusal marks pending message failed with reason',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'blocked' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Chat is locked during PROBLEM phase.',
        });
        expect(s.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'blocked',
            state: 'failed',
            reason: 'Chat is locked during PROBLEM phase.',
          },
        ]);
      },
    },
    {
      name: 'timeout marks pending message failed with timeout reason',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'slow' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Request timed out. Please try again.',
        });
        expect(s.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'slow',
            state: 'failed',
            reason: 'Request timed out. Please try again.',
          },
        ]);
      },
    },
    {
      name: 'drop with message in snapshot confirms pending message',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'saved before drop' });
        s = run(s, { type: 'CONNECTION_DROPPED' });
        expect(s.outbox).toEqual([{ localId: 'loc-1', body: 'saved before drop', state: 'sending' }]);

        const saved = makeChatMsg('srv-saved', 'saved before drop', ME);
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [{ ...saved, reactions: [] }] },
          receivedAt: 1_700_000_001_000,
        });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'saved before drop')).toHaveLength(1);
      },
    },
    {
      name: 'drop with message not in snapshot marks it failed with unconfirmed reason',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'lost in drop' });
        s = run(s, { type: 'CONNECTION_DROPPED' });
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [] },
          receivedAt: 1_700_000_001_000,
        });
        expect(s.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'lost in drop',
            state: 'failed',
            reason: 'We could not confirm this message.',
            unconfirmed: true,
          },
        ]);
      },
    },
    {
      name: 'drop with same body already known before drop does not confirm pending message',
      runCase: () => {
        const oldMsg = makeChatMsg('srv-old', 'repeat me', ME);
        let s = makeLiveState([oldMsg]);
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'repeat me' });
        s = run(s, { type: 'CONNECTION_DROPPED' });
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [{ ...oldMsg, reactions: [] }] },
          receivedAt: 1_700_000_001_000,
        });
        expect(s.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'repeat me',
            state: 'failed',
            reason: 'We could not confirm this message.',
            unconfirmed: true,
          },
        ]);
      },
    },
    {
      name: 'two equal pending messages with one new match in snapshot confirms one and fails the other',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'dup' });
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-2', body: 'dup' });
        s = run(s, { type: 'CONNECTION_DROPPED' });
        const oneSaved = makeChatMsg('srv-dup-1', 'dup', ME);
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [{ ...oneSaved, reactions: [] }] },
          receivedAt: 1_700_000_001_000,
        });
        expect(s.outbox).toEqual([
          {
            localId: 'loc-2',
            body: 'dup',
            state: 'failed',
            reason: 'We could not confirm this message.',
            unconfirmed: true,
          },
        ]);
        expect(s.messages.filter((m) => m.body === 'dup')).toHaveLength(1);
      },
    },
    {
      name: 'retry moves failed message to end as new pending message and ignores repeat retry',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'first' });
        s = run(s, { type: 'OUTBOX_ACK_FAIL', localId: 'loc-1', reason: 'Err' });
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-2', body: 'second' });

        s = run(s, { type: 'OUTBOX_RETRY', oldLocalId: 'loc-1', newLocalId: 'loc-3' });
        expect(s.outbox).toEqual([
          { localId: 'loc-2', body: 'second', state: 'sending' },
          { localId: 'loc-3', body: 'first', state: 'sending' },
        ]);

        // Second retry on already-retried oldLocalId is a no-op
        const afterDup = run(s, { type: 'OUTBOX_RETRY', oldLocalId: 'loc-1', newLocalId: 'loc-4' });
        expect(afterDup.outbox).toEqual(s.outbox);
      },
    },
    {
      name: 'delete removes item from outbox',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'bye' });
        s = run(s, { type: 'OUTBOX_ACK_FAIL', localId: 'loc-1', reason: 'Err' });
        s = run(s, { type: 'OUTBOX_DELETE', localId: 'loc-1' });
        expect(s.outbox).toEqual([]);
      },
    },
    {
      name: 'end of stay clears pending and failed messages',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'pending' });
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-2', body: 'failed' });
        s = run(s, { type: 'OUTBOX_ACK_FAIL', localId: 'loc-2', reason: 'Err' });

        const ended = run(s, { type: 'STAY_ENDED' });
        expect(ended.outbox).toEqual([]);

        const closed = run(s, {
          type: 'EVENT_ROOM_CLOSED',
          payload: { roomId: ROOM_ID, closedByUserId: ME, message: 'Closed' },
        });
        expect(closed.outbox).toEqual([]);
      },
    },
    {
      name: 'timeout then chat:new clears the unconfirmed failed message',
      runCase: () => {
        const msg = makeChatMsg('srv-late', 'timed out but saved', ME);
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'timed out but saved' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Request timed out. Please try again.',
          unconfirmed: true,
        });
        expect(s.outbox).toHaveLength(1);

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'timed out but saved')).toHaveLength(1);
      },
    },
    {
      name: 'timeout, drop, then in the snapshot clears the unconfirmed failed message',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'timeout then drop' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Request timed out. Please try again.',
          unconfirmed: true,
        });
        s = run(s, { type: 'CONNECTION_DROPPED' });

        const saved = makeChatMsg('srv-snap-late', 'timeout then drop', ME);
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [{ ...saved, reactions: [] }] },
          receivedAt: 1_700_000_002_000,
        });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'timeout then drop')).toHaveLength(1);
      },
    },
    {
      name: 'unconfirmed then a queued chat:new clears the unconfirmed failed message',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'queued arrival' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Request timed out. Please try again.',
          unconfirmed: true,
        });
        s = run(s, { type: 'CONNECTION_DROPPED' });

        // Arrives while reconnecting (queued until snapshot applies)
        const queuedMsg = makeChatMsg('srv-queued', 'queued arrival', ME);
        s = run(s, { type: 'EVENT_CHAT_NEW', payload: queuedMsg });
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [] },
          receivedAt: 1_700_000_003_000,
        });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'queued arrival')).toHaveLength(1);
      },
    },
    {
      name: 'two equal texts, one sending and one unconfirmed, matches sending first',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'same' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Request timed out. Please try again.',
          unconfirmed: true,
        });
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-2', body: 'same' });

        // On chat:new, sending (loc-2) is matched before unconfirmed (loc-1)
        const msg1 = makeChatMsg('srv-1', 'same', ME);
        const afterChat = run(s, { type: 'EVENT_CHAT_NEW', payload: msg1 });
        expect(afterChat.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'same',
            state: 'failed',
            reason: 'Request timed out. Please try again.',
            unconfirmed: true,
          },
        ]);

        // On snapshot after drop, sending (loc-2) is also matched before unconfirmed (loc-1)
        let dropped = run(s, { type: 'CONNECTION_DROPPED' });
        dropped = run(dropped, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [{ ...msg1, reactions: [] }] },
          receivedAt: 1_700_000_004_000,
        });
        expect(dropped.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'same',
            state: 'failed',
            reason: 'Request timed out. Please try again.',
            unconfirmed: true,
          },
        ]);
      },
    },
    {
      name: 'a refused message is never matched by chat:new or snapshot',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'refused text' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Chat is locked during PROBLEM phase.',
        });

        const msg = makeChatMsg('srv-ref', 'refused text', ME);
        const afterChat = run(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(afterChat.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'refused text',
            state: 'failed',
            reason: 'Chat is locked during PROBLEM phase.',
          },
        ]);

        let dropped = run(s, { type: 'CONNECTION_DROPPED' });
        dropped = run(dropped, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [{ ...msg, reactions: [] }] },
          receivedAt: 1_700_000_005_000,
        });
        expect(dropped.outbox).toEqual([
          {
            localId: 'loc-1',
            body: 'refused text',
            state: 'failed',
            reason: 'Chat is locked during PROBLEM phase.',
          },
        ]);
      },
    },
    {
      name: 'stores unconfirmed flag on outbox items without a separate unconfirmedOutboxIds list',
      runCase: () => {
        expect('unconfirmedOutboxIds' in initialRoomState).toBe(false);
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', localId: 'loc-1', body: 'flag check' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          localId: 'loc-1',
          reason: 'Request timed out. Please try again.',
          unconfirmed: true,
        });
        expect('unconfirmedOutboxIds' in s).toBe(false);
        expect(s.outbox[0]?.unconfirmed).toBe(true);
      },
    },
  ])('$name', ({ runCase }) => {
    runCase();
  });
});
