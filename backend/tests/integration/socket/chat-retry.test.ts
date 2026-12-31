import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { createRoom, db, iso, str } from '../../helpers/fixtures.ts';
import { databaseUrl } from '../../helpers/env.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

type Client = Awaited<ReturnType<typeof connect>>;
type Message = { id: string; body: string; createdAt: string; clientMessageId: string | null };
const ask = (socket: Client, event: string, data: object) => socket.timeout(6000).emitWithAck(event, data);
const send = (socket: Client, data: object) => ask(socket, 'chat:send', data);

async function discussion() {
  const room = await setup();
  await ask(room.host, 'room:phase:set', { ...room.ids, phase: 'DISCUSSION' });
  const seen: Message[] = [];
  room.guest.on('chat:new', (message: Message) => seen.push(message));
  // The guest's own marker arrives after everything the server emitted before it.
  async function delivered(socket = room.host) {
    const marker = waitFor(room.guest, 'chat:new');
    await ask(socket, 'room:phase:set', { ...room.ids, phase: 'DISCUSSION' });
    expect(await send(socket, { ...room.ids, body: 'marker' })).toMatchObject({ ok: true });
    await marker;
    return seen.filter((message) => message.body !== 'marker').map((message) => message.body);
  }
  return { ...room, seen, delivered };
}

const rows = async (clientMessageId: string) =>
  (await db.query('SELECT id,body,room_id,sender_user_id FROM room_messages WHERE client_message_id=$1 ORDER BY id',
    [clientMessageId])).rows;

test('the ack is the message of chat:new, with or without clientMessageId', async () => {
  const { account, host, ids, both } = await discussion();
  const clientMessageId = crypto.randomUUID();
  const event = both('chat:new');
  const ack = await send(host, { ...ids, body: 'hi', clientMessageId });
  expect(ack).toEqual({ ok: true, data: await event });
  expect(ack.data).toEqual({
    ...ids, id: str, body: 'hi', createdAt: iso, clientMessageId, messageType: 'text',
    senderUserId: account.user.id, senderName: 'Ada', questionId: null, mentions: [], senderAvatarUrl: account.user.avatarUrl,
  });
  expect(await rows(clientMessageId)).toEqual([
    { id: ack.data.id, body: 'hi', room_id: ids.roomId, sender_user_id: account.user.id },
  ]);
  const plain = [];
  for (let i = 0; i < 2; i++) {
    const next = both('chat:new');
    const result = await send(host, { ...ids, body: 'same' });
    expect(result).toEqual({ ok: true, data: await next });
    expect(result.data.clientMessageId).toBeNull();
    plain.push(result.data.id);
  }
  expect(new Set(plain).size).toBe(2);
});

test('a retry acks the first message, also from another socket and after a reconnect', async () => {
  const { account, host, ids, delivered } = await discussion();
  const clientMessageId = crypto.randomUUID();
  const first = await send(host, { ...ids, body: 'first', clientMessageId });
  expect(first).toMatchObject({ ok: true, data: { body: 'first', clientMessageId } });
  expect(await send(host, { ...ids, body: 'changed', clientMessageId })).toEqual(first);
  const second = await connect(account.token);
  await ask(second, 'room:join', ids);
  expect(await send(second, { ...ids, body: 'first', clientMessageId })).toEqual(first);
  host.disconnect();
  second.disconnect();
  const fresh = await connect(account.token);
  await ask(fresh, 'room:join', ids);
  expect(await send(fresh, { ...ids, body: 'first', clientMessageId })).toEqual(first);
  expect(await delivered(fresh)).toEqual(['first']);
  expect(await rows(clientMessageId)).toEqual([expect.objectContaining({ id: first.data.id, body: 'first' })]);
});

test('a saved message is confirmed while chat is locked, a new one is refused', async () => {
  const { host, ids, delivered } = await discussion();
  const clientMessageId = crypto.randomUUID();
  const first = await send(host, { ...ids, body: 'saved', clientMessageId });
  expect(first.ok).toBe(true);
  await ask(host, 'room:phase:set', { ...ids, phase: 'PROBLEM' });
  expect(await send(host, { ...ids, body: 'saved', clientMessageId })).toEqual(first);
  const late = crypto.randomUUID();
  expect(await send(host, { ...ids, body: 'late', clientMessageId: late })).toMatchObject({ code: 'CHAT_LOCKED' });
  expect(await rows(late)).toEqual([]);
  expect(await delivered()).toEqual(['saved']);
});

test('a retry in a later session of the room acks the first message', async () => {
  const { account, host, guest, ids } = await discussion();
  const clientMessageId = crypto.randomUUID();
  const first = await send(host, { ...ids, body: 'old', clientMessageId });
  expect(first.ok).toBe(true);
  host.disconnect();
  guest.disconnect();
  await db.query('UPDATE room_sessions SET ended_at=now() WHERE id=$1', [ids.sessionId]);
  const later = await connect(account.token);
  const { data } = await ask(later, 'room:join', ids);
  expect(data.sessionId).not.toBe(ids.sessionId);
  const next = { ...ids, sessionId: data.sessionId };
  const events = vi.fn();
  later.on('chat:new', events);
  expect(await send(later, { ...next, body: 'old', clientMessageId })).toEqual(first);
  expect(await send(later, { ...next, body: 'new', clientMessageId: crypto.randomUUID() }))
    .toMatchObject({ code: 'CHAT_LOCKED' });
  expect(events).not.toHaveBeenCalled();
  expect(await rows(clientMessageId)).toHaveLength(1);
});

test('two sends of one id at the same moment write one row and emit once', async () => {
  const { account, host, ids, delivered } = await discussion();
  const second = await connect(account.token);
  await ask(second, 'room:join', ids);
  await ask(host, 'room:phase:set', { ...ids, phase: 'DISCUSSION' });
  const clientMessageId = crypto.randomUUID();
  const blocker = new pg.Client({ connectionString: databaseUrl });
  await blocker.connect();
  let sent: Promise<{ ok: boolean; data: Message }[]>;
  try {
    // SHARE lets both look the id up and stops both inserts.
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE room_messages IN SHARE MODE');
    sent = Promise.all([host, second].map((s) => send(s, { ...ids, body: 'once', clientMessageId })));
    await vi.waitFor(async () => expect((await db.query(
      `SELECT 1 FROM pg_locks WHERE NOT granted AND relation='room_messages'::regclass
       AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`,
    )).rowCount).toBe(2), { timeout: 4000 });
  } finally {
    await blocker.end();
  }
  const [a, b] = await sent;
  expect([a.ok, b.ok]).toEqual([true, true]);
  expect(a.data).toEqual(b.data);
  expect(await rows(clientMessageId)).toEqual([expect.objectContaining({ id: a.data.id })]);
  expect(await delivered()).toEqual(['once']);
});

test('two users may use the same id', async () => {
  const { host, guest, ids, delivered } = await discussion();
  const clientMessageId = crypto.randomUUID();
  const mine = await send(host, { ...ids, body: 'mine', clientMessageId });
  const theirs = await send(guest, { ...ids, body: 'theirs', clientMessageId });
  expect([mine.ok, theirs.ok]).toEqual([true, true]);
  expect(theirs.data).toMatchObject({ body: 'theirs', clientMessageId });
  expect(theirs.data.id).not.toBe(mine.data.id);
  expect(await rows(clientMessageId)).toHaveLength(2);
  expect(await delivered()).toEqual(['mine', 'theirs']);
});

test('the same user using an id in another room gets INVALID_INPUT', async () => {
  const { account, host, ids } = await discussion();
  const clientMessageId = crypto.randomUUID();
  expect(await send(host, { ...ids, body: 'here', clientMessageId })).toMatchObject({ ok: true });
  const other = await createRoom(account);
  const there = { roomId: other.id, sessionId: other.activeSessionId };
  expect(await ask(host, 'room:leave', ids)).toEqual({ ok: true, data: { state: 'released' } });
  expect(await ask(host, 'room:join', there)).toMatchObject({ ok: true });
  expect(await ask(host, 'room:phase:set', { ...there, phase: 'DISCUSSION' })).toEqual({ ok: true });
  const events = vi.fn();
  host.on('chat:new', events);
  expect(await send(host, { ...there, body: 'here', clientMessageId })).toMatchObject({
    ok: false, code: 'INVALID_INPUT',
  });
  expect(events).not.toHaveBeenCalled();
  expect(await rows(clientMessageId)).toEqual([expect.objectContaining({ room_id: ids.roomId })]);
});

test('a retry of a deleted message is MESSAGE_NOT_FOUND and adds no row', async () => {
  const { host, ids, delivered } = await discussion();
  const clientMessageId = crypto.randomUUID();
  const first = await send(host, { ...ids, body: 'gone', clientMessageId });
  await db.query('UPDATE room_messages SET deleted_at=now() WHERE id=$1', [first.data.id]);
  expect(await send(host, { ...ids, body: 'gone', clientMessageId })).toMatchObject({
    ok: false, code: 'MESSAGE_NOT_FOUND',
  });
  expect(await rows(clientMessageId)).toHaveLength(1);
  expect(await delivered()).toEqual(['gone']);
});

test('retries count for the chat limit', async () => {
  const { host, ids } = await discussion();
  const message = { ...ids, body: 'again', clientMessageId: crypto.randomUUID() };
  const first = await send(host, message);
  for (let i = 0; i < 4; i++) expect(await send(host, message)).toEqual(first);
  expect(first.data).toBeDefined();
  expect(await send(host, message)).toMatchObject({ code: 'RATE_LIMITED' });
});
