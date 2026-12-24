import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';

type Account = Awaited<ReturnType<typeof register>>;

async function race(roomId: string, table: 'room_members' | 'room_sessions', users: Account[]) {
  const locker = await db.connect();
  try {
    await locker.query('BEGIN');
    await locker.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`);
    const joins = Promise.all(users.map(async user =>
      await api.post(`/api/rooms/${roomId}/join`).set(user.auth),
    ));
    const deadline = Date.now() + 5000;
    let waiting = 0;
    do {
      const { rows } = await locker.query(
        `SELECT count(DISTINCT pid)::int AS waiting FROM pg_locks
         WHERE database = (SELECT oid FROM pg_database WHERE datname=current_database())
           AND relation=$1::regclass AND NOT granted AND mode='RowExclusiveLock'`, [table],
      );
      waiting = rows[0].waiting;
    } while (waiting < 2 && Date.now() < deadline);
    await locker.query('COMMIT');
    const [first, second] = await joins;
    expect(waiting).toBe(2);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(first.body.sessionId).toBeTypeOf('string');
    expect(second.body.sessionId).toBe(first.body.sessionId);
    return first.body.sessionId;
  } finally {
    locker.release(true);
  }
}

test('simultaneous joins by a new member share membership and attendance', async () => {
  const room = await createRoom(await register());
  const guest = await register();
  const sessionId = await race(room.id, 'room_members', [guest, guest]);
  expect(sessionId).toBe(room.activeSessionId);
  expect((await db.query('SELECT id FROM room_members WHERE room_id=$1 AND user_id=$2',
    [room.id, guest.user.id])).rows).toHaveLength(1);
  expect((await db.query(
    'SELECT id FROM session_participants WHERE session_id=$1 AND user_id=$2 AND left_at IS NULL',
    [sessionId, guest.user.id])).rows).toHaveLength(1);
});

test('simultaneous joins by different users open just one session', async () => {
  const room = await createRoom(await register());
  await db.query('UPDATE room_sessions SET ended_at=now() WHERE room_id=$1', [room.id]);
  const id = await race(room.id, 'room_sessions', [await register(), await register()]);
  expect((await db.query('SELECT id FROM room_sessions WHERE room_id=$1 AND ended_at IS NULL',
    [room.id])).rows).toEqual([{ id }]);
});
