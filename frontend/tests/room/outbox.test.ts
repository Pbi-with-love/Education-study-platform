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
  senderUserId = ME,
  clientMessageId: string | null = null,
): NewChatMessage {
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
    clientMessageId,
  };
}

function makeLiveState(initialMessages: RoomSnapshot['messages'] = []): RoomState {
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
    messages: initialMessages,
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
        const msg = makeChatMsg('srv-1', 'Hello world', ME, 'cid-1');
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'Hello world' });
        expect(s.outbox).toEqual([{ clientMessageId: 'cid-1', body: 'Hello world', state: 'sending' }]);

        s = run(s, { type: 'OUTBOX_ACK_OK', clientMessageId: 'cid-1', message: msg });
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
        const msg = makeChatMsg('srv-2', 'Fast broadcast', ME, 'cid-1');
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'Fast broadcast' });

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'Fast broadcast')).toHaveLength(1);

        s = run(s, { type: 'OUTBOX_ACK_OK', clientMessageId: 'cid-1', message: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'Fast broadcast')).toHaveLength(1);
      },
    },
    {
      name: 'same body from another person does not confirm my pending message',
      runCase: () => {
        const otherMsg = makeChatMsg('srv-other', 'same text', OTHER, 'cid-1');
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'same text' });

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: otherMsg });
        expect(s.outbox).toEqual([{ clientMessageId: 'cid-1', body: 'same text', state: 'sending' }]);
        expect(s.messages.some((m) => m.id === 'srv-other')).toBe(true);
      },
    },
    {
      name: 'refusal marks pending message failed with reason',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'blocked' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          clientMessageId: 'cid-1',
          reason: 'Chat is locked during PROBLEM phase.',
        });
        expect(s.outbox).toEqual([
          {
            clientMessageId: 'cid-1',
            body: 'blocked',
            state: 'failed',
            reason: 'Chat is locked during PROBLEM phase.',
          },
        ]);
      },
    },
    {
      name: 'timeout marks pending message failed with unconfirmed reason and no unconfirmed flag',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'slow' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          clientMessageId: 'cid-1',
          reason: 'We could not confirm this message.',
        });
        expect(s.outbox).toEqual([
          {
            clientMessageId: 'cid-1',
            body: 'slow',
            state: 'failed',
            reason: 'We could not confirm this message.',
          },
        ]);
        expect('unconfirmed' in s.outbox[0]).toBe(false);
      },
    },
    {
      name: 'drop keeps sending entry sending so return can repeat it; hides it if snapshot has matching new message',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'saved before drop' });
        s = run(s, { type: 'CONNECTION_DROPPED' });
        expect(s.outbox).toEqual([{ clientMessageId: 'cid-1', body: 'saved before drop', state: 'sending' }]);

        const saved = { ...makeChatMsg('srv-saved', 'saved before drop', ME), reactions: [] };
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [saved] },
          receivedAt: 1_700_000_001_000,
        });
        expect(s.outbox).toEqual([
          { clientMessageId: 'cid-1', body: 'saved before drop', state: 'sending', hidden: true },
        ]);
        expect(s.messages.filter((m) => m.body === 'saved before drop')).toHaveLength(1);
      },
    },
    {
      name: 'drop with message not in snapshot keeps it sending (visible) for automatic repeat',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'lost in drop' });
        s = run(s, { type: 'CONNECTION_DROPPED' });
        s = run(s, {
          type: 'SNAPSHOT_APPLIED',
          snapshot: { ...fixtureSnapshot, messages: [] },
          receivedAt: 1_700_000_001_000,
        });
        expect(s.outbox).toEqual([{ clientMessageId: 'cid-1', body: 'lost in drop', state: 'sending' }]);
      },
    },
    {
      name: 'retry keeps clientMessageId and place, and ignores retry while already sending',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'first' });
        s = run(s, { type: 'OUTBOX_ACK_FAIL', clientMessageId: 'cid-1', reason: 'Err' });
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-2', body: 'second' });

        s = run(s, { type: 'OUTBOX_RETRY', clientMessageId: 'cid-1' });
        expect(s.outbox).toEqual([
          { clientMessageId: 'cid-1', body: 'first', state: 'sending' },
          { clientMessageId: 'cid-2', body: 'second', state: 'sending' },
        ]);

        // Second retry while already sending is a no-op
        const afterDup = run(s, { type: 'OUTBOX_RETRY', clientMessageId: 'cid-1' });
        expect(afterDup.outbox).toEqual(s.outbox);
      },
    },
    {
      name: 'delete removes item from outbox',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'bye' });
        s = run(s, { type: 'OUTBOX_ACK_FAIL', clientMessageId: 'cid-1', reason: 'Err' });
        s = run(s, { type: 'OUTBOX_DELETE', clientMessageId: 'cid-1' });
        expect(s.outbox).toEqual([]);
      },
    },
    {
      name: 'end of stay clears pending and failed messages',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'pending' });
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-2', body: 'failed' });
        s = run(s, { type: 'OUTBOX_ACK_FAIL', clientMessageId: 'cid-2', reason: 'Err' });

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
      name: 'timeout then chat:new with same clientMessageId settles failed entry',
      runCase: () => {
        const msg = makeChatMsg('srv-late', 'timed out but saved', ME, 'cid-1');
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'timed out but saved' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          clientMessageId: 'cid-1',
          reason: 'We could not confirm this message.',
        });
        expect(s.outbox).toHaveLength(1);

        s = run(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(s.outbox).toEqual([]);
        expect(s.messages.filter((m) => m.body === 'timed out but saved')).toHaveLength(1);
      },
    },
    {
      name: 'chat:new with matching body but different clientMessageId never settles a failed entry',
      runCase: () => {
        let s = makeLiveState();
        s = run(s, { type: 'OUTBOX_ENQUEUE', clientMessageId: 'cid-1', body: 'refused text' });
        s = run(s, {
          type: 'OUTBOX_ACK_FAIL',
          clientMessageId: 'cid-1',
          reason: 'Chat is locked during PROBLEM phase.',
        });

        const msg = makeChatMsg('srv-ref', 'refused text', ME, 'cid-other');
        const afterChat = run(s, { type: 'EVENT_CHAT_NEW', payload: msg });
        expect(afterChat.outbox).toEqual([
          {
            clientMessageId: 'cid-1',
            body: 'refused text',
            state: 'failed',
            reason: 'Chat is locked during PROBLEM phase.',
          },
        ]);
      },
    },
  ])('$name', ({ runCase }) => {
    runCase();
  });
});
