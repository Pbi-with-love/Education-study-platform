import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, db } from '../../helpers/fixtures.ts';
import { databaseUrl } from '../../helpers/env.ts';
import { setup } from '../../helpers/socket.ts';

async function stopped(table: 'room_messages' | 'room_sessions') {
  const blocker = new pg.Client({ connectionString: databaseUrl });
  await blocker.connect();
  await blocker.query('BEGIN');
  await blocker.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
  const waiting = () => vi.waitFor(async () => expect((await db.query(
    `SELECT 1 FROM pg_locks WHERE NOT granted AND relation=$1::regclass
     AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`, [table],
  )).rowCount).toBe(1), { timeout: 4000 });
  return { blocker, waiting };
}

const count = async (roomId: string) =>
  (await db.query('SELECT id FROM room_messages WHERE room_id=$1', [roomId])).rowCount;

async function discussion() {
  const room = await setup();
  await room.host.timeout(2000).emitWithAck('room:phase:set', { ...room.ids, phase: 'DISCUSSION' });
  return room;
}

test('a room closed while the message is looked up: CHAT_LOCKED and no row', async () => {
  const { account, guest, ids } = await discussion();
  const { blocker, waiting } = await stopped('room_messages');
  let sent: Promise<unknown>;
  try {
    sent = guest.timeout(8000).emitWithAck('chat:send', {
      ...ids, body: 'late', clientMessageId: crypto.randomUUID(),
    });
    await waiting();
    await api.post('/api/rooms/' + ids.roomId + '/close').set(account.auth).expect(200);
  } finally {
    await blocker.end();
  }
  expect(await sent).toMatchObject({ ok: false, code: 'CHAT_LOCKED' });
  expect(await count(ids.roomId)).toBe(0);
});

test('a session ended under a message that waits for the phase: CHAT_LOCKED and no row', async () => {
  const { guest, ids } = await discussion();
  const { blocker, waiting } = await stopped('room_sessions');
  let sent: Promise<unknown>;
  try {
    sent = guest.timeout(8000).emitWithAck('chat:send', { ...ids, body: 'late' });
    await waiting();
    await blocker.query("UPDATE study_rooms SET status='archived' WHERE id=$1", [ids.roomId]);
    await blocker.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1', [ids.sessionId]);
    await blocker.query('COMMIT');
  } finally {
    await blocker.end();
  }
  expect(await sent).toMatchObject({ ok: false, code: 'CHAT_LOCKED' });
  expect(await count(ids.roomId)).toBe(0);
});
