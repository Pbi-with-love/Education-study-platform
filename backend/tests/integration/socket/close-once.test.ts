import { errors } from '../../helpers/boot.ts';
import { test, expect, vi } from 'vitest';
import { db } from '../../helpers/fixtures.ts';
import { setup } from '../../helpers/socket.ts';
test('close outside the joined room refuses without events', async () => {
  const { host } = await setup(false);
  const roomId = crypto.randomUUID();
  const events = vi.fn();
  host.onAny(events);
  expect(await host.timeout(2000).emitWithAck('room:close', { roomId })).toMatchObject({
    ok: false, code: 'NOT_IN_ROOM',
  });
  expect(events).not.toHaveBeenCalled();
});
test('socket close rolls back before announcing', async () => {
  const { host, ids } = await setup(false);
  const events = vi.fn();
  host.onAny(events);
  const log = errors();
  try {
    await db.query(`CREATE FUNCTION reject_close() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'blocked'; END $$;
CREATE TRIGGER reject_close BEFORE UPDATE ON session_participants FOR EACH ROW EXECUTE FUNCTION reject_close()`);
    host.emit('room:close', { roomId: ids.roomId });
    await vi.waitFor(() => expect(log()).toContainEqual(expect.objectContaining({ msg: '[socket room:close]', err: expect.anything() })));
    expect((await db.query('SELECT status FROM study_rooms WHERE id=$1', [ids.roomId])).rows).toEqual([
      { status: 'active' },
    ]);
    expect(events).not.toHaveBeenCalled();
  } finally {

    await db.query('DROP FUNCTION IF EXISTS reject_close() CASCADE');
  }
});
