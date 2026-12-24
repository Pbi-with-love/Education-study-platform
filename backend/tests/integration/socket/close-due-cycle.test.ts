import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { db } from '../../helpers/fixtures.ts';
import { databaseUrl } from '../../helpers/env.ts';
import { setup, waitFor } from '../../helpers/socket.ts';

test('closing a room with a due cycle announces the end once, then the close', async () => {
  const { host, guest, ids } = await setup();
  expect(await host.timeout(2000).emitWithAck('pomodoro:start', ids)).toEqual({ ok: true });
  const events = [host, guest].map((socket) => {
    const seen: unknown[] = [];
    socket.onAny((event, payload) => {
      if (event === 'pomodoro:ended' || event === 'room:closed') seen.push([event, payload]);
    });
    return seen;
  });
  const closed = [host, guest].map((socket) => waitFor(socket, 'room:closed'));
  // The row lock keeps the ticker away until the close is waiting for the cycle itself.
  const blocker = new pg.Client({ connectionString: databaseUrl });
  await blocker.connect();
  let ack: Promise<unknown>;
  try {
    await blocker.query('BEGIN');
    await blocker.query('UPDATE pomodoro_cycles SET ends_at=started_at WHERE room_id=$1', [ids.roomId]);
    ack = host.timeout(8000).emitWithAck('room:close', { roomId: ids.roomId });
    await vi.waitFor(async () => expect((await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'",
    )).rowCount).toBe(1), { timeout: 4000 });
    await blocker.query('COMMIT');
  } finally {
    await blocker.end();
  }
  expect(await ack).toEqual({ ok: true });
  await Promise.all(closed);
  for (const seen of events)
    expect(seen).toEqual([
      ['pomodoro:ended', { roomId: ids.roomId, cycleType: 'focus' }],
      ['room:closed', expect.objectContaining({ roomId: ids.roomId })],
    ]);
});
