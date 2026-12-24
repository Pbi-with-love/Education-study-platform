import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, error, iso, register, str } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';

type Account = Awaited<ReturnType<typeof register>>;
type Message = { id: string; body: string };

async function fixture(extra?: object) {
  const owner = await register();
  const room = await createRoom(owner, undefined, extra);
  const read = (before?: string, account: Account = owner, roomId: string = room.id) =>
    api.get('/api/rooms/' + roomId + '/messages').query(before === undefined ? {} : { before }).set(account.auth);
  return { owner, roomId: room.id as string, sessionId: room.activeSessionId as string, read };
}

// Bodies 1..n, one microsecond apart; `same` numbers share one created_at.
async function insert(
  { owner, roomId, sessionId }: Awaited<ReturnType<typeof fixture>>, n: number,
  { same = [0, 0], start = '2026-01-01T00:00:00Z' } = {},
) {
  await db.query(
    `INSERT INTO room_messages(room_id,session_id,sender_user_id,body,message_type,created_at)
     SELECT $1,$2,$3,i::text,'text',
       $4::timestamptz + (CASE WHEN i BETWEEN $6 AND $7 THEN $6 ELSE i END) * interval '1 microsecond'
     FROM generate_series(1,$5::int) i`,
    [roomId, sessionId, owner.user.id, start, n, same[0], same[1]],
  );
}

const ordered = async (roomId: string): Promise<string[]> =>
  (await db.query(
    'SELECT id FROM room_messages WHERE room_id=$1 AND deleted_at IS NULL ORDER BY created_at,id', [roomId],
  )).rows.map((row) => row.id);
const ids = (messages: Message[]) => messages.map((message) => message.id);

async function walk(read: Awaited<ReturnType<typeof fixture>>['read']) {
  const pages: string[][] = [];
  let before: string | undefined;
  for (;;) {
    const { body } = await read(before).expect(200);
    expect(body.ok).toBe(true);
    pages.unshift(ids(body.messages));
    if (!body.hasMore) return pages;
    before = body.messages[0].id;
    expect(pages.length).toBeLessThan(10);
  }
}

test('walking back gives every message once, in (created_at, id) order', async () => {
  const room = await fixture();
  await insert(room, 120, { same: [31, 90] });
  const expected = await ordered(room.roomId);
  const pages = await walk(room.read);
  expect(pages.map((page) => page.length)).toEqual([20, 50, 50]);
  expect(pages.flat()).toEqual(expected);
  // The join and the snapshot cut through the identical times the same way.
  const join = await api.post('/api/rooms/' + room.roomId + '/join').set(room.owner.auth).expect(200);
  expect(ids(join.body.messages)).toEqual(expected.slice(-50));
  await insert(room, 40, { same: [1, 40], start: '2026-02-01T00:00:00Z' });
  const latest = await ordered(room.roomId);
  const socket = await connect(room.owner.token);
  const { data } = await socket.timeout(5000).emitWithAck('room:join', {
    roomId: room.roomId, sessionId: room.sessionId,
  });
  expect(ids(data.messages)).toEqual(latest.slice(-50));
  expect(ids((await room.read().expect(200)).body.messages)).toEqual(latest.slice(-50));
  expect((await walk(room.read)).flat()).toEqual(latest);
});

test('a page has the shape of the snapshot messages, with reactions', async () => {
  const room = await fixture();
  expect((await room.read().expect(200)).body).toEqual({ ok: true, messages: [], hasMore: false });
  await insert(room, 2);
  const [first, second] = await ordered(room.roomId);
  await db.query("INSERT INTO message_reactions(message_id,user_id,reaction_code) VALUES($1,$2,'🔥')",
    [second, room.owner.user.id]);
  const { user } = room.owner;
  const shape = (id: string, body: string, reactions: object[]) => ({
    id, body, messageType: 'text', createdAt: iso, senderUserId: user.id, senderName: 'Ada',
    questionId: null, senderAvatarUrl: str, reactions,
  });
  expect((await room.read().expect(200)).body).toEqual({
    ok: true, hasMore: false,
    messages: [shape(first, '1', []), shape(second, '2', [{ reaction: '🔥', userId: user.id, username: user.username }])],
  });
});

test('hasMore is false when exactly 50 are left', async () => {
  const room = await fixture();
  await insert(room, 50);
  expect((await room.read().expect(200)).body).toMatchObject({ hasMore: false });
  await insert(room, 50, { start: '2026-02-01T00:00:00Z' });
  const newest = (await room.read().expect(200)).body;
  expect(newest.hasMore).toBe(true);
  const rest = (await room.read(newest.messages[0].id).expect(200)).body;
  expect(rest.hasMore).toBe(false);
  expect(ids(rest.messages)).toEqual((await ordered(room.roomId)).slice(0, 50));
});

test('deleted messages are left out, a deleted one still works as a position', async () => {
  const room = await fixture();
  await insert(room, 53);
  const all = await ordered(room.roomId);
  await db.query('UPDATE room_messages SET deleted_at=now() WHERE id=ANY($1)', [[all[1], all[52]]]);
  const newest = (await room.read().expect(200)).body;
  expect(ids(newest.messages)).toEqual([...all.slice(2, 52)]);
  expect(newest.hasMore).toBe(true);
  const older = (await room.read(all[52]).expect(200)).body;
  expect(ids(older.messages)).toEqual(ids(newest.messages));
  expect((await room.read(all[1]).expect(200)).body).toMatchObject({
    messages: [{ id: all[0] }], hasMore: false,
  });
});

test('before must be a message of this room, ids must be UUIDs', async () => {
  const room = await fixture();
  const other = await createRoom(room.owner);
  const { rows } = await db.query(
    "INSERT INTO room_messages(room_id,body) VALUES($1,'elsewhere') RETURNING id", [other.id]);
  const notFound = error('Message not found.', 'MESSAGE_NOT_FOUND');
  for (const before of [rows[0].id, crypto.randomUUID()]) await room.read(before).expect(404, notFound);
  for (const response of [room.read('x'), room.read(''), room.read(undefined, room.owner, 'x')])
    expect((await response.expect(400)).body.code).toBe('INVALID_INPUT');
});

test('only an active member of a live room they may enter can read', async () => {
  const open = await fixture();
  const hidden = await fixture({ visibility: 'private' });
  const guest = await register();
  const member = (roomId: string, status: string) => db.query(
    `INSERT INTO room_members(room_id,user_id,member_status) VALUES($1,$2,$3)
     ON CONFLICT (room_id,user_id) DO UPDATE SET member_status=$3`, [roomId, guest.user.id, status]);
  const notMember = error('You are not a member of this room.', 'NOT_A_MEMBER');
  const invite = error('You need an invite to join this room.', 'INVITE_REQUIRED');
  const banned = error('You are banned from this room.', 'BANNED');
  const closed = error('This room is closed.', 'ROOM_CLOSED');

  await open.read(undefined, guest, crypto.randomUUID()).expect(404, error('Room not found.'));
  await open.read(undefined, guest).expect(403, notMember);
  await hidden.read(undefined, guest).expect(403, invite);
  await member(open.roomId, 'left');
  await open.read(undefined, guest).expect(403, notMember);
  await member(hidden.roomId, 'left');
  await hidden.read(undefined, guest).expect(403, invite);
  await member(hidden.roomId, 'active');
  await hidden.read(undefined, guest).expect(200);
  await hidden.read().expect(200);
  await member(open.roomId, 'banned');
  await open.read(undefined, guest).expect(403, banned);
  await api.post('/api/rooms/' + open.roomId + '/close').set(open.owner.auth).expect(200);
  await open.read().expect(409, closed);
  await open.read(undefined, guest).expect(409, closed);
});

test('a full room is readable and reading writes nothing', async () => {
  const room = await fixture({ maxCapacity: 2 });
  const inside = await register(), outside = await register();
  const path = '/api/rooms/' + room.roomId;
  await api.post(path + '/join').set(inside.auth).expect(200);
  await db.query('INSERT INTO room_members(room_id,user_id) VALUES($1,$2)', [room.roomId, outside.user.id]);
  await api.post(path + '/join').set(outside.auth).expect(409);
  await insert(room, 3);
  const state = async () => Promise.all(['room_members', 'room_sessions', 'session_participants'].map(
    async (table) => (await db.query(`SELECT * FROM ${table} ORDER BY 1,2`)).rows));
  const before = await state();
  expect((await room.read(undefined, outside).expect(200)).body.messages).toHaveLength(3);
  expect(await state()).toEqual(before);
  await db.query('UPDATE session_participants SET left_at=now() WHERE session_id=$1', [room.sessionId]);
  await db.query('UPDATE room_sessions SET ended_at=now() WHERE id=$1', [room.sessionId]);
  const ended = await state();
  await room.read(undefined, outside).expect(200);
  expect(await state()).toEqual(ended);
});

test('the number of queries does not grow with the number of messages', async () => {
  const room = await fixture();
  async function add(n: number, start: string) {
    await insert(room, n, { start });
    await db.query(
      `INSERT INTO message_reactions(message_id,user_id,reaction_code)
       SELECT id,$2,'🔥' FROM room_messages WHERE room_id=$1 ON CONFLICT DO NOTHING`,
      [room.roomId, room.owner.user.id]);
  }
  async function measure(n: number) {
    const spy = vi.spyOn(pg.Client.prototype, 'query');
    try {
      expect((await room.read().expect(200)).body.messages).toHaveLength(n);
      expect(spy.mock.calls.length).toBeGreaterThan(0);
      return spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
  }
  await add(2, '2026-01-01T00:00:00Z');
  const two = await measure(2);
  await add(48, '2026-02-01T00:00:00Z');
  expect(await measure(50)).toBe(two);
});

test('the snapshot plus pages fill a gap of 70 messages', async () => {
  const room = await fixture();
  await insert(room, 5);
  const known = new Set(await ordered(room.roomId));
  await insert(room, 70, { start: '2026-02-01T00:00:00Z' });
  const socket = await connect(room.owner.token);
  const { data } = await socket.timeout(5000).emitWithAck('room:join', {
    roomId: room.roomId, sessionId: room.sessionId,
  });
  let missed = ids(data.messages);
  while (!known.has(missed[0])) {
    const { body } = await room.read(missed[0]).expect(200);
    missed = [...ids(body.messages), ...missed];
    if (!body.hasMore) break;
  }
  expect(missed.filter((id) => !known.has(id))).toEqual((await ordered(room.roomId)).slice(5));
});
