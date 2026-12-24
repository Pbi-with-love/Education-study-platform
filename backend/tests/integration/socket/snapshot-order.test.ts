import pg from 'pg';
import { test, expect, vi } from 'vitest';
import { db } from '../../helpers/fixtures.ts';
import { setup, waitFor } from '../../helpers/socket.ts';

test.each(['updates', 'end'])('a blocked snapshot cannot undo delivered %s', async mode => {
  const { host, guest, ids } = await setup();
  const send = (event: string, data = {}) => host.timeout(5000).emitWithAck(event, { ...ids, ...data });
  await guest.timeout(5000).emitWithAck('room:join', { ...ids, lurk: true });
  await send('goal:set', { goals: [{ text: 'old' }] });
  await send('question:ask', { body: 'old', isAnonymous: true });

  // Let the roster load. Hold one of the parallel reads until the viewer receives the change.
  const table = mode === 'end' ? 'questions' : 'pomodoro_cycles';
  const lock = await db.connect();
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try {
    await lock.query('BEGIN');
    await lock.query('LOCK TABLE ' + table + ' IN ACCESS EXCLUSIVE MODE');
    const joining = guest.timeout(8000).emitWithAck('room:join', { ...ids, lurk: true });
    await vi.waitFor(async () => {
      expect((await db.query(`SELECT 1 FROM pg_locks WHERE NOT granted AND relation=$1::regclass
        AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`, [table])).rowCount)
        .toBeGreaterThan(0);
      expect(spy.mock.calls.some(([sql]) => String(sql).includes('FROM session_goals'))).toBe(true);
      expect(spy.mock.calls.some(([sql]) => String(sql).includes('FROM questions q LEFT JOIN'))).toBe(true);
    });
    if (mode === 'end') {
      const ended = waitFor(guest, 'session:ended');
      await send('room:leave');
      await ended;
    } else {
      const delivered = Promise.all([waitFor(guest, 'goal:updated'), waitFor(guest, 'question:updated')]);
      await send('goal:set', { goals: [{ text: 'new' }] });
      await send('question:ask', { body: 'new', isAnonymous: true });
      await delivered;
    }
    await lock.query('COMMIT');
    const { data } = await joining;
    if (mode === 'end') expect(data).toMatchObject({ sessionId: null, goals: [], questions: [] });
    else {
      expect(data.goals).toMatchObject([{ goals: [{ text: 'new' }] }]);
      expect(data.questions).toMatchObject([{ body: 'old' }, { body: 'new' }]);
    }
  } finally {
    spy.mockRestore();
    lock.release(true);
  }
});
