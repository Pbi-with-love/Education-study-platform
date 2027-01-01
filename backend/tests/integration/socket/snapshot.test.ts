import { expect, test, vi } from 'vitest';
import { roomSeatingSchema } from '@nexus/contracts';
import { api, createRoom, db, register, vacate } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

type Client = Awaited<ReturnType<typeof connect>>;
const ask = (socket: Client, event: string, data: object) => socket.timeout(6000).emitWithAck(event, data);

async function fixture() {
  const owner = await register();
  const member = await register();
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const path = '/api/rooms/' + room.id;
  const join = () => api.post(path + '/join').set(member.auth).expect(200);
  await join();
  const host = await connect(owner.token);
  const guest = await connect(member.token);
  expect(await ask(host, 'room:join', ids)).toMatchObject({ ok: true });
  return { owner, member, ids, path, host, guest, join };
}

test('snapshot equals ack and contains the last 50 messages with reactions', async () => {
  const { owner, host, ids, join } = await fixture();
  await join();
  const { rows } = await db.query(
    `INSERT INTO room_messages(room_id,session_id,sender_user_id,body,message_type,created_at)
     SELECT $1,$2,$3,i::text,'text',clock_timestamp()-((51-i)*interval '1 second')
     FROM generate_series(1,51) i RETURNING id, body`, [ids.roomId, ids.sessionId, owner.user.id]);
  const messageId = rows.find((row) => row.body === '51').id;
  await ask(host, 'reaction:send', { ...ids, messageId, reaction: '🔥' });
  const event = waitFor(host, 'room:snapshot');
  const ack = await ask(host, 'room:join', ids);
  expect(ack).toEqual({ ok: true, data: await event });
  const { messages, ...snapshot } = ack.data;
  expect(snapshot).toEqual({ ...ids, isLurker: false, phase: 'PROBLEM', timer: null, viewerCount: 0, groupId: null, previewEnabled: true, previewRevision: 0, previewPending: false, goals: [], questions: [], myQuestions: { askedIds: [], votedIds: [] },
    seating: { ...ids, seatRevision: expect.any(Number), seats: [{ seatId: 's01', userId: owner.user.id, connected: true, look: expect.any(Object) }] },
    controllerUserId: owner.user.id, serverTime: expect.any(Number), participants: [{
      userId: owner.user.id, displayName: 'Ada', username: owner.user.username, avatarUrl: owner.user.avatarUrl,
      headline: owner.user.headline, level: 1, role: 'host', connected: true, socketId: host.id,
      isMicOn: false, isCameraOn: false, isScreenSharing: false, status: 'reading',
    }] });
  roomSeatingSchema.parse(ack.data.seating);
  expect(messages.map((m: { body: string }) => m.body)).toEqual(Array.from({ length: 50 }, (_, i) => String(i + 2)));
  expect(messages[0].reactions).toEqual([]);
  expect(messages[49]).toEqual({ id: messageId, body: '51', messageType: 'text', createdAt: expect.any(String),
    senderUserId: owner.user.id, senderName: 'Ada', questionId: null, mentions: [], senderAvatarUrl: owner.user.avatarUrl,
    reactions: [{ userId: owner.user.id, username: owner.user.username, reaction: '🔥' }] });
});

test('one tile follows newest tab, shared status and committed role changes', async () => {
  const { owner, host, guest, member, ids, path } = await fixture();
  const joined = waitFor(host, 'participant:joined');
  const self = vi.fn();
  guest.on('participant:joined', self);
  await ask(guest, 'room:join', { ...ids, status: 'stuck' });
  expect(await joined).toMatchObject({ participant: { status: 'stuck', socketId: guest.id } });
  expect(self).not.toHaveBeenCalled();
  const tab = await connect(member.token);
  const legacy = waitFor(tab, 'room:joined');
  const updated = waitFor(host, 'participant:updated');
  const { data } = await ask(tab, 'room:join', { ...ids, mediaState: { isMicOn: true } });
  expect(data.participants).toHaveLength(2);
  expect((await legacy).participants).toEqual([expect.objectContaining({ socketId: host.id })]);
  expect(await updated).toMatchObject({ participant: { socketId: tab.id, isMicOn: false, status: 'stuck' } });
  for (const [event, change] of [
    ['participant:status', { status: 'coding' }],
  ] as const) {
    const next = waitFor(host, 'participant:updated');
    await ask(tab, event, { ...ids, ...change });
    expect(await next).toMatchObject({ participant: { ...change, socketId: tab.id } });
  }
  const back = waitFor(host, 'participant:updated');
  await ask(tab, 'room:leave', ids);
  expect(await back).toMatchObject({ participant: { socketId: guest.id, status: 'coding' } });
  const role = waitFor(host, 'participant:updated');
  await api.patch(path + '/members/' + member.user.id).set(owner.auth).send({ role: 'moderator' }).expect(200);
  expect(await role).toMatchObject({ participant: { userId: member.user.id, role: 'moderator' } });
});

test('viewers count once and never appear by name', async () => {
  const { host, guest, ids, member } = await fixture();
  const live = vi.fn();
  host.on('participant:joined', live).on('participant:updated', live).on('participant:left', live);
  await vacate(member); // Watch and a held chair exclude each other (091)
  const tab = await connect(member.token);
  const added = waitFor(host, 'room:viewers');
  for (const socket of [guest, tab]) {
    const { data } = await ask(socket, 'room:join', { ...ids, lurk: true });
    expect(data.viewerCount).toBe(1);
    expect(data.participants).toEqual([expect.objectContaining({ socketId: host.id })]);
  }
  expect(await added).toEqual({ roomId: ids.roomId, count: 1 });
  await ask(guest, 'room:leave', ids);
  const removed = waitFor(host, 'room:viewers');
  tab.disconnect();
  expect(await removed).toEqual({ roomId: ids.roomId, count: 0 });
  expect(live).not.toHaveBeenCalled();
});

test('chat concurrent with join is in the snapshot or delivered live', async () => {
  const { host, guest, ids } = await fixture();
  await ask(host, 'room:phase:set', { ...ids, phase: 'DISCUSSION' });
  const bodies: string[] = [];
  guest.on('chat:new', (message) => bodies.push(message.body));
  const [{ data }, sent] = await Promise.all([
    ask(guest, 'room:join', ids), ask(host, 'chat:send', { ...ids, body: 'race' }),
  ]);
  expect(sent.ok).toBe(true);
  await vi.waitFor(() => expect([...bodies, ...data.messages.map((m: { body: string }) => m.body)]).toContain('race'));
});
