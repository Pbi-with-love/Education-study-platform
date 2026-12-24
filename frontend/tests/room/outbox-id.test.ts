import { describe, expect, it } from 'vitest';
import type { NewChatMessage, RoomSnapshot } from '@nexus/contracts';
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

function makeChatMsg(
  id: string,
  body: string,
  clientMessageId: string | null = null,
  senderUserId = ME,
  questionId: string | null = null,
  createdAt = '2026-12-20T10:20:00.000Z',
): NewChatMessage {
  return {
    id,
    questionId,
    roomId: ROOM_ID,
    sessionId: SESSION_ID,
    body,
    createdAt,
    senderUserId,
    senderName: senderUserId === ME ? fixtureUser.displayName : 'Maya Chen',
    senderAvatarUrl: null,
    messageType: 'text',
    clientMessageId,
  };
}

function makeLiveState(messages: RoomSnapshot['messages'] = []): RoomState {
  const started = roomReducer(initialRoomState, {
    type: 'STAY_START',
    room: fixturePublicRoom,
    sessionId: SESSION_ID,
    myUserId: ME,
    isLurking: false,
  });
  return roomReducer(started, {
    type: 'SNAPSHOT_APPLIED',
    snapshot: { ...fixtureSnapshot, messages },
    receivedAt: 1_700_000_000_000,
  });
}

describe('Spec 027b: outbox by clientMessageId', () => {
  it.each([
    {
      name: 'ack before chat:new settles entry and shows message once',
      runCase: () => {
        const cid = '11111111-1111-4111-8111-111111111111';
        const msg = makeChatMsg('srv-1', 'Hello', cid);
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'Hello' });
        s = roomReducer(s, { type: 'OUTBOX_ACK_OK', clientMessageId: cid, message: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.id === 'srv-1')).toHaveLength(1);

        s = roomReducer(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.id === 'srv-1')).toHaveLength(1);
      },
    },
    {
      name: 'ack after chat:new settles entry and shows message once',
      runCase: () => {
        const cid = '22222222-2222-4222-8222-222222222222';
        const msg = makeChatMsg('srv-2', 'Fast', cid);
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'Fast' });
        s = roomReducer(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.id === 'srv-2')).toHaveLength(1);

        s = roomReducer(s, { type: 'OUTBOX_ACK_OK', clientMessageId: cid, message: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.id === 'srv-2')).toHaveLength(1);
      },
    },
    {
      name: 'two entries with the same body answered in reverse settle by exact clientMessageId',
      runCase: () => {
        const cid1 = '33333333-3333-4333-8333-333333333331';
        const cid2 = '33333333-3333-4333-8333-333333333332';
        const msg2 = makeChatMsg('srv-b', 'ping', cid2);
        const msg1 = makeChatMsg('srv-a', 'ping', cid1);
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid1, body: 'ping' });
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid2, body: 'ping' });

        s = roomReducer(s, { type: 'EVENT_CHAT_NEW', payload: msg2 });
        expect(s.outbox.map((o) => o.clientMessageId)).toEqual([cid1]);

        s = roomReducer(s, { type: 'OUTBOX_ACK_OK', clientMessageId: cid1, message: msg1 });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'ping')).toHaveLength(2);
      },
    },
    {
      name: 'the same clientMessageId from another person does not settle my entry',
      runCase: () => {
        const cid = '44444444-4444-4444-8444-444444444444';
        const otherMsg = makeChatMsg('srv-other', 'hi', cid, OTHER);
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'hi' });
        s = roomReducer(s, { type: 'EVENT_CHAT_NEW', payload: otherMsg });
        expect(s.outbox).toHaveLength(1);
        expect(s.outbox[0].clientMessageId).toBe(cid);
      },
    },
    {
      name: 'chat:new with my clientMessageId settles even a failed entry without unconfirmed flag',
      runCase: () => {
        const cid = '55555555-5555-4555-8555-555555555555';
        const msg = makeChatMsg('srv-late', 'late', cid, ME);
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'late' });
        s = roomReducer(s, {
          type: 'OUTBOX_ACK_FAIL',
          clientMessageId: cid,
          reason: 'We could not confirm this message.',
        });
        expect('unconfirmed' in s.outbox[0]).toBe(false);

        s = roomReducer(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.id === 'srv-late')).toHaveLength(1);
      },
    },
    {
      name: 'Retry keeps the same clientMessageId and keeps its place in the outbox',
      runCase: () => {
        const cid1 = '66666666-6666-4666-8666-666666666661';
        const cid2 = '66666666-6666-4666-8666-666666666662';
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid1, body: 'first', questionId: 'q-1' });
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid2, body: 'second' });
        s = roomReducer(s, { type: 'OUTBOX_ACK_FAIL', clientMessageId: cid1, reason: 'Failed' });

        s = roomReducer(s, { type: 'OUTBOX_RETRY', clientMessageId: cid1 });
        expect(s.outbox.map((o) => o.clientMessageId)).toEqual([cid1, cid2]);
        expect(s.outbox[0]).toMatchObject({
          clientMessageId: cid1,
          body: 'first',
          questionId: 'q-1',
          state: 'sending',
        });
        expect(s.outbox[0].reason).toBeUndefined();
      },
    },
    {
      name: 'hidden entry: snapshot with one new message of mine hides at most one matching sending entry; ack still decides',
      runCase: () => {
        const cid1 = '77777777-7777-4777-8777-777777777771';
        const cid2 = '77777777-7777-4777-8777-777777777772';
        const oldHeld = { ...makeChatMsg('srv-old', 'dup', null, ME), reactions: [] };
        let s = makeLiveState([oldHeld]);
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid1, body: 'dup' });
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid2, body: 'dup' });
        s = roomReducer(s, { type: 'CONNECTION_DROPPED' });

        // Snapshot brings oldHeld (already held) + 1 new message with body 'dup'
        const newInSnap = { ...makeChatMsg('srv-new-1', 'dup', null, ME), reactions: [] };
        s = roomReducer(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [oldHeld, newInSnap] },
          receivedAt: 1_700_000_002_000,
        });

        // Both stay sending (not settled by body!), first is hidden, second is visible
        expect(s.outbox).toHaveLength(2);
        expect(s.outbox[0]).toMatchObject({ clientMessageId: cid1, state: 'sending', hidden: true });
        expect(s.outbox[1].clientMessageId).toBe(cid2);
        expect(s.outbox[1].state).toBe('sending');
        expect(Boolean(s.outbox[1].hidden)).toBe(false);

        // If hidden entry fails on repeat ack, it becomes visible failed
        s = roomReducer(s, { type: 'OUTBOX_ACK_FAIL', clientMessageId: cid1, reason: 'Failed' });
        expect(s.outbox[0]).toMatchObject({ clientMessageId: cid1, state: 'failed' });
        expect(Boolean(s.outbox[0].hidden)).toBe(false);
      },
    },
    {
      name: 'hidden entry stays hidden over a second drop, when its message is already held',
      runCase: () => {
        const cid = '99999999-9999-4999-8999-999999999999';
        const mine = { ...makeChatMsg('srv-new', 'dup', null, ME), reactions: [] };
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'dup' });
        for (let drop = 0; drop < 2; drop += 1) {
          s = roomReducer(s, { type: 'CONNECTION_DROPPED' });
          s = roomReducer(s, {
            type: 'SNAPSHOT_APPLIED',
            snapshot: { ...fixtureSnapshot, messages: [mine] },
            receivedAt: 1_700_000_002_000,
          });
          expect(s.outbox[0]).toMatchObject({ state: 'sending', hidden: true });
        }
      },
    },
    {
      name: 'end of stay clears outbox',
      runCase: () => {
        const cid = '88888888-8888-4888-8888-888888888888';
        let s = makeLiveState();
        s = roomReducer(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'pending' });
        expect(roomReducer(s, { type: 'STAY_ENDED' }).outbox).toEqual([]);
      },
    },
  ])('$name', ({ runCase }) => {
    runCase();
  });
});
