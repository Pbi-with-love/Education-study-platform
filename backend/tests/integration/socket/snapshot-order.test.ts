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

test('three overtaken reads still ack and replay the final goals, question and vote in order', async () => {
  const { host, guest, ids } = await setup();
  const send = (event: string, data: object) => host.timeout(5000).emitWithAck(event, { ...ids, ...data });
  const gates = await Promise.all([db.connect(), db.connect(), db.connect()]);
  const block = async (index: number) => {
    await gates[index].query('BEGIN');
    await gates[index].query('LOCK TABLE pomodoro_cycles IN ACCESS EXCLUSIVE MODE');
  };
  const waiting = (mode: string) => vi.waitFor(async () => {
    const { rowCount } = await db.query(`SELECT 1 FROM pg_locks WHERE NOT granted AND mode=$1
      AND relation='pomodoro_cycles'::regclass AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`, [mode]);
    expect(rowCount).toBe(1);
  });
  const afterSnapshot: string[] = [];
  let latestGoal = '', latestQuestion = '', votes = 0;
  guest.on('room:snapshot', snapshot => {
    afterSnapshot.length = 0;
    latestGoal = snapshot.goals[0]?.goals[0]?.text;
    latestQuestion = snapshot.questions.at(-1)?.body;
    votes = snapshot.questions.at(-1)?.voteCount;
  });
  guest.on('goal:updated', ({ goals }) => {
    afterSnapshot.push('goal');
    latestGoal = goals[0].text;
  });
  guest.on('question:updated', ({ question }) => {
    afterSnapshot.push(question.body);
    latestQuestion = question.body;
    votes = question.voteCount;
  });
  // A third member votes while the guest's pipeline is occupied by the join.
  const { api, register } = await import('../../helpers/fixtures.ts');
  const { connect } = await import('../../helpers/socket.ts');
  const member = await register();
  await api.post('/api/rooms/' + ids.roomId + '/join').set(member.auth).expect(200);
  const voter = await connect(member.token);
  await voter.timeout(5000).emitWithAck('room:join', ids);
  try {
    await block(0);
    const joining = guest.timeout(8000).emitWithAck('room:join', ids);
    for (let i = 0; i < 3; i++) {
      await waiting('AccessShareLock');
      // Queue the next exclusive lock behind this read and ahead of its retry.
      const next = i < 2 ? block(i + 1) : undefined;
      if (next) await waiting('AccessExclusiveLock');
      const delivery = waitFor(guest, 'question:updated', 2);
      const asked = waitFor<{ question: { id: string } }>(host, 'question:updated');
      await send('goal:set', { goals: [{ text: 'g' + i }] });
      await send('question:ask', { body: 'q' + i, isAnonymous: true });
      const questionId = (await asked).question.id;
      await voter.timeout(5000).emitWithAck('question:vote', { ...ids, questionId, vote: true });
      await delivery;
      await gates[i].query('COMMIT');
      await next;
    }
    expect(await joining).toMatchObject({ ok: true });
    expect(afterSnapshot).toEqual(['goal', 'q0', 'q0', 'goal', 'q1', 'q1', 'goal', 'q2', 'q2']);
    expect([latestGoal, latestQuestion, votes]).toEqual(['g2', 'q2', 1]);
  } finally {
    for (const gate of gates) gate.release(true);
  }
});
