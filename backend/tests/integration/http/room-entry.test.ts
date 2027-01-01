import { describe, expect, test, vi } from 'vitest';
import { api, createRoom, db, error, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { createRoomRepository } from '../../../src/modules/rooms/repositories/repository.ts';
import { createSessionRepository } from '../../../src/modules/sessions/repositories/repository.ts';
import { createSessionService } from '../../../src/modules/sessions/services/service.ts';
import { fake } from '../../unit/fakes.ts';

type Account = Awaited<ReturnType<typeof register>>;

const join = (user: Account, roomId: string) => api.post(`/api/rooms/${roomId}/join`).set(user.auth);
const cancel = (user: Account, requestId: string) =>
  api.delete(`/api/library/entries/${requestId}`).set(user.auth)
    .expect(200, { ok: true, entry: { requestId, state: 'released' } });
const ban = (roomId: string, user: Account) =>
  db.query("UPDATE room_members SET member_status='banned' WHERE room_id=$1 AND user_id=$2", [
    roomId,
    user.user.id,
  ]);
const set = (roomId: string, column: 'visibility' | 'max_capacity' | 'status', value: string | number) =>
  db.query(`UPDATE study_rooms SET ${column}=$2 WHERE id=$1`, [roomId, value]);
const snapshot = async () =>
  (
    await db.query(`SELECT
      (SELECT jsonb_agg(t ORDER BY t.id) FROM room_members t) AS members,
      (SELECT jsonb_agg(t ORDER BY t.id) FROM room_sessions t) AS sessions,
      (SELECT jsonb_agg(t ORDER BY t.id) FROM session_participants t) AS participants,
      (SELECT jsonb_agg(t ORDER BY t.id) FROM achievements t) AS achievements,
      (SELECT count(*)::int FROM user_achievements) AS unlocked`)
  ).rows[0];

async function refused(user: Account, roomId: string, status: number, message: string, code: string) {
  const before = await snapshot();
  const res = await join(user, roomId);
  expect([res.status, res.body]).toEqual([status, error(message, code)]);
  expect(await snapshot()).toEqual(before);
}
const banned = [403, 'You are banned from this room.', 'BANNED'] as const;
const invite = [403, 'You need an invite to join this room.', 'INVITE_REQUIRED'] as const;
const full = [409, 'This room is full.', 'ROOM_FULL'] as const;

test('a banned user is refused and nothing is written, but a closed or missing room is reported first', async () => {
  const room = await createRoom(await register());
  const guest = await register();
  await join(guest, room.id).expect(200);
  await ban(room.id, guest);
  await refused(guest, room.id, ...banned);
  await set(room.id, 'status', 'archived');
  await refused(guest, room.id, 409, 'This room is closed.', 'ROOM_CLOSED');
  await refused(guest, crypto.randomUUID(), 404, 'Room not found.', 'ROOM_NOT_FOUND');
});

test.each(['private', 'unlisted'])('a %s room takes only its host and active members', async (visibility) => {
  const owner = await register();
  const room = await createRoom(owner);
  const member = await register();
  await join(member, room.id).expect(200);
  await set(room.id, 'visibility', visibility);
  await refused(await register(), room.id, ...invite);
  await join(member, room.id).expect(200);
  await join(owner, room.id).expect(200);
  await db.query("UPDATE room_members SET member_status='left' WHERE room_id=$1 AND user_id=$2", [
    room.id,
    member.user.id,
  ]);
  await refused(member, room.id, ...invite);
});

test('a full room lets in only current seat holders, including after the host leaves', async () => {
  const owner = await register();
  const hostRequest = crypto.randomUUID();
  const room = await createRoom(owner, undefined, { requestId: hostRequest });
  await set(room.id, 'max_capacity', 2);
  const [first, second] = [await register(), await register()];
  const firstRequest = crypto.randomUUID();
  await join(first, room.id).send({ requestId: firstRequest }).expect(200);
  await join(first, room.id).send({ requestId: firstRequest }).expect(200);
  await refused(second, room.id, ...full);
  await cancel(first, firstRequest);
  await join(second, room.id).expect(200);
  await refused(first, room.id, ...full);
  await cancel(owner, hostRequest);
  await join(first, room.id).expect(200);
  await refused(owner, room.id, ...full);
});

test('joining never changes a role, and a new row is host only for the host', async () => {
  const owner = await register();
  const room = await createRoom(owner);
  const [moderator, member] = [await register(), await register()];
  await join(moderator, room.id).expect(200);
  await db.query("UPDATE room_members SET role='moderator' WHERE room_id=$1 AND user_id=$2", [
    room.id,
    moderator.user.id,
  ]);
  const role = async (user: Account) =>
    (
      await db.query('SELECT role FROM room_members WHERE room_id=$1 AND user_id=$2', [
        room.id,
        user.user.id,
      ])
    ).rows[0]?.role;
  for (const user of [owner, moderator, member]) await join(user, room.id).expect(200);
  expect([await role(owner), await role(moderator), await role(member)]).toEqual([
    'host',
    'moderator',
    'member',
  ]);
  await db.query('DELETE FROM room_members WHERE room_id=$1 AND user_id=$2', [room.id, owner.user.id]);
  await join(owner, room.id).expect(200);
  expect(await role(owner)).toBe('host');
});

// Holds the room row so that the requests really overlap.
async function contend(roomId: string, actions: (() => Promise<string>)[]) {
  const locker = await db.connect();
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM study_rooms WHERE id=$1 FOR UPDATE', [roomId]);
    const running: Promise<string>[] = [];
    let settled = 0;
    let waiting = 0;
    for (const action of actions) {
      running.push(action().finally(() => settled++));
      // A request that takes no lock finishes instead of waiting; stop waiting so its result is asserted.
      await vi.waitFor(async () => {
        // Not on `locker`: pg_stat_activity is frozen inside a transaction.
        const { rows } = await db.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname=current_database() AND wait_event_type='Lock'`,
        );
        waiting = rows[0].n;
        if (!settled) expect(waiting).toBe(running.length);
      }, 5000);
    }
    await locker.query('COMMIT');
    return { results: await Promise.all(running), waiting };
  } finally {
    locker.release(true);
  }
}

async function entrant(kind: string, roomId: string, sessionId: string) {
  const user = await register();
  if (kind === 'http') {
    return {
      user,
      enter: async () => {
        const res = await join(user, roomId);
        return res.body.ok ? 'entered' : String(res.body.code);
      },
    };
  }
  // A socket entrant is an active member whose attendance is closed.
  const requestId = crypto.randomUUID();
  await join(user, roomId).send({ requestId }).expect(200);
  await cancel(user, requestId);
  const socket = await connect(user.token);
  return {
    user, socket,
    enter: async () => {
      const ack = await socket.timeout(8000).emitWithAck('room:join', { roomId, sessionId });
      return ack.ok ? 'entered' : String(ack.code);
    },
  };
}
const openRows = async (sessionId: string) =>
  (
    await db.query('SELECT user_id FROM session_participants WHERE session_id=$1 AND left_at IS NULL', [
      sessionId,
    ])
  ).rows.map((row) => row.user_id);

test.each([
  ['http', 'http'],
  ['http', 'socket'],
  ['socket', 'socket'],
])('two parallel joins (%s, %s) for the last place: one enters, one gets ROOM_FULL', async (a, b) => {
  const owner = await register();
  const room = await createRoom(owner);
  const entrants = [
    await entrant(a, room.id, room.activeSessionId),
    await entrant(b, room.id, room.activeSessionId),
  ];
  await set(room.id, 'max_capacity', 2);
  const before = await snapshot();
  const { results, waiting } = await contend(
    room.id,
    entrants.map((e) => e.enter),
  );
  expect([...results].sort()).toEqual(['ROOM_FULL', 'entered']);
  expect(waiting).toBe(2);
  const winner = entrants[results.indexOf('entered')].user.user.id;
  expect((await openRows(room.activeSessionId)).sort()).toEqual([owner.user.id, winner].sort());
  const after = await snapshot();
  const loser = entrants[results.indexOf('ROOM_FULL')].user.user.id;
  const mine = (rows: { user_id: string }[]) => rows.filter((row) => row.user_id === loser);
  expect(mine(after.members)).toEqual(mine(before.members));
  expect(mine(after.participants)).toEqual(mine(before.participants));
});

test('close after a join that committed first', async () => {
  const room = await createRoom(await register());
  const guest = await register();
  const sessions = createSessionService({
    repo: createSessionRepository(db),
    rooms: fake({}),
    recentMessages: vi.fn(),
  });
  await createRoomRepository(db).transaction(async (client, tx) => {
    // The close transaction starts first, but the join gets the room lock first.
    await client.findRoom(room.id);
    await join(guest, room.id).expect(200);
    await client.archive(room.id);
    await sessions.endSessions(room.id, tx);
  });
  const { rows } = await db.query(
    `SELECT r.status, s.ended_at >= s.started_at AS ended, p.left_at >= p.joined_at AS left
     FROM study_rooms r JOIN room_sessions s ON s.room_id = r.id
     JOIN session_participants p ON p.session_id = s.id WHERE r.id = $1`,
    [room.id],
  );
  expect(rows).toEqual(Array(2).fill({ status: 'archived', ended: true, left: true }));
});

describe.each(['http', 'socket'])('%s join against closing the room', (kind) => {
  test('ends inside and then closed, or as ROOM_CLOSED', async () => {
    for (const closeFirst of [false, true]) {
      const owner = await register();
      const room = await createRoom(owner);
      const guest = await entrant(kind, room.id, room.activeSessionId);
      const close = async () => String((await api.post(`/api/rooms/${room.id}/close`).set(owner.auth)).status);
      const actions = closeFirst ? [close, guest.enter] : [guest.enter, close];
      const { results } = await contend(room.id, actions);
      // Postgres serves row lock waiters in order, so a close that queued first wins.
      if (!closeFirst && guest.socket && results[0] === 'ROOM_CLOSED') {
        expect(results).toEqual(['ROOM_CLOSED', '200']);
        const received = vi.fn();
        guest.socket.onAny(received);
        await api.post('/api/rooms/' + room.id + '/close').set(owner.auth).expect(200);
        expect(await guest.socket.timeout(2000).emitWithAck('room:leave', { roomId: room.id }))
          .toMatchObject({ code: 'NOT_IN_ROOM' });
        expect(received).not.toHaveBeenCalled();
      } else expect(results).toEqual(closeFirst ? ['200', 'ROOM_CLOSED'] : ['entered', '200']);
      const { rows } = await db.query(
        `SELECT
           (SELECT count(*)::int FROM room_sessions WHERE room_id=$1 AND ended_at IS NULL) AS sessions,
           (SELECT count(*)::int FROM session_participants p JOIN room_sessions s ON s.id=p.session_id
            WHERE s.room_id=$1 AND p.left_at IS NULL) AS attendance`,
        [room.id],
      );
      expect(rows[0]).toEqual({ sessions: 0, attendance: 0 });
    }
  });
});
