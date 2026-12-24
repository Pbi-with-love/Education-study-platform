import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, expect, test, vi } from 'vitest';
import { api, createRoom, iso, register } from '../../helpers/fixtures.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

test('removed requests produce no response to the host', async () => {
  const { host, ids } = await setup(false);
  const events: string[] = [];
  host.onAny((event) => events.push(event));
  host.emit('ai:room:ask', { ...ids, body: 'help' });
  host.emit('ai:private:ask', { body: 'help' });
  host.emit('question:ask', { ...ids, body: 'why?', isAnonymous: true });
  host.emit('question:upvote', { ...ids, questionId: 'q-1' });
  await delay(1000);
  expect(events).toEqual([]);
});

async function joinPair() {
  const account = await register();
  const room = await createRoom(account);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const host = await connect(account.token);
  const member = await register();
  await api.post('/api/rooms/' + room.id + '/join').set(member.auth).expect(200);
  const guest = await connect(member.token);
  const received = vi.fn();
  for (const socket of [host, guest]) {
    socket.on('ai:room:new', received);
    const ready = waitFor(socket, 'room:presence');
    socket.emit('room:join', ids);
    await ready;
  }
  return { host, guest, account, ids, received };
}

test('first and subsequent joins produce no room AI messages', async () => {
  const { received } = await joinPair();
  await delay(5000);
  expect(received).not.toHaveBeenCalled();
});

test('five discussion chats keep their shape without AI timers or messages', async () => {
  const timers = vi.spyOn(globalThis, 'setTimeout');
  const { host, guest, account, ids, received } = await joinPair();
  host.emit('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  await waitFor(host, 'room:phase:changed');
  vi.spyOn(Math, 'random').mockReturnValue(0);
  for (let i = 1; i <= 5; i++) {
    const body = 'message ' + i;
    const messages = [host, guest].map((socket) => waitFor(socket, 'chat:new'));
    host.emit('chat:send', { ...ids, body });
    for (const message of await Promise.all(messages)) {
      expect(message).toEqual({
        ...ids, body, id: expect.stringMatching(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/), createdAt: iso,
        senderName: 'Ada', senderUserId: account.user.id,
        senderAvatarUrl: account.user.avatarUrl, messageType: 'text', clientMessageId: null,
      });
    }
  }
  const delays = timers.mock.calls.map(([, ms]) => ms);
  expect.soft(delays.filter((ms) => ms === 4000 || ms === 1500 || ms === 600000)).toEqual([]);
  await delay(5000);
  expect(received).not.toHaveBeenCalled();
});
