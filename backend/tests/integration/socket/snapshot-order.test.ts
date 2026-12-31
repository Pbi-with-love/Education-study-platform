import pg from 'pg';
import { test, expect, vi } from 'vitest';
import { db } from '../../helpers/fixtures.ts';
import { setup, waitFor } from '../../helpers/socket.ts';

test.each(['updates', 'end'])('a blocked snapshot cannot undo delivered %s', async mode => {
  const { host, guest, ids } = await setup(false);
  const send = (event: string, data = {}) => host.timeout(5000).emitWithAck(event, { ...ids, ...data });
  // The HTTP join of setup holds a chair; release it before watching.
  await guest.timeout(5000).emitWithAck('room:join', ids);
  await guest.timeout(5000).emitWithAck('room:leave', ids);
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
    expect(afterSnapshot).toEqual(['goal', 'q2']);
    expect([latestGoal, latestQuestion, votes]).toEqual(['g2', 'q2', 1]);
  } finally {
    for (const gate of gates) gate.release(true);
  }
});

async function interruptThreeReads({ guest, ids }: Awaited<ReturnType<typeof setup>>,
  interrupt: (read: number) => Promise<void>) {
  // The HTTP join of setup holds a chair; release it before watching.
  await guest.timeout(5000).emitWithAck('room:join', ids);
  await guest.timeout(5000).emitWithAck('room:leave', ids);
  // HTTP joins and session ends can proceed while the viewer waits for reactions.
  const gates = await Promise.all([db.connect(), db.connect(), db.connect()]);
  const block = async (index: number) => {
    await gates[index].query('BEGIN');
    await gates[index].query('LOCK TABLE message_reactions IN ACCESS EXCLUSIVE MODE');
  };
  const waiting = (mode: string) => vi.waitFor(async () => {
    const { rowCount } = await db.query(`SELECT 1 FROM pg_locks WHERE NOT granted AND mode=$1
      AND relation='message_reactions'::regclass AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`, [mode]);
    expect(rowCount).toBe(1);
  });
  try {
    await block(0);
    const joining = guest.timeout(10000).emitWithAck('room:join', { ...ids, lurk: true });
    for (let i = 0; i < gates.length; i++) {
      await waiting('AccessShareLock');
      const next = i < 2 ? block(i + 1) : undefined;
      if (next) await waiting('AccessExclusiveLock');
      await interrupt(i + 1);
      await gates[i].query('COMMIT');
      await next;
    }
    const ack = await joining;
    expect(ack.ok).toBe(true);
    return ack.data;
  } finally {
    for (const gate of gates) gate.release(true);
  }
}

test('viewer rejoining across two session ends gets no replay from the ended sessions', async () => {
  const room = await setup(false);
  const { host, guest, account, ids } = room;
  const { api } = await import('../../helpers/fixtures.ts');
  const path = '/api/rooms/' + ids.roomId;
  // The HTTP join of setup holds a chair; release it before watching.
  await guest.timeout(5000).emitWithAck('room:join', ids);
  await guest.timeout(5000).emitWithAck('room:leave', ids);
  await guest.timeout(5000).emitWithAck('room:join', { ...ids, lurk: true });
  const replay: string[] = [];
  guest.on('room:snapshot', () => { replay.length = 0; });
  for (const event of ['goal:updated', 'question:updated', 'question:mine', 'session:ended'])
    guest.on(event, () => replay.push(event));
  const snapshot = await interruptThreeReads(room, async read => {
    if (read === 1) {
      const changed = waitFor(guest, 'question:updated');
      await host.timeout(5000).emitWithAck('goal:set', { ...ids, goals: [{ text: 'old' }] });
      await host.timeout(5000).emitWithAck('question:ask', { ...ids, body: 'old', isAnonymous: true });
      await changed;
    } else if (read === 2) {
      const ended = waitFor(guest, 'session:ended');
      await host.timeout(5000).emitWithAck('room:leave', ids);
      expect(await ended).toMatchObject(ids);
    } else {
      const ended = waitFor(guest, 'session:ended');
      const requestId = crypto.randomUUID();
      const { body: { sessionId } } = await api.post(path + '/join').set(account.auth).send({ requestId }).expect(200);
      expect(sessionId).not.toBe(ids.sessionId);
      await api.delete('/api/library/entries/' + requestId).set(account.auth).expect(200);
      expect(await ended).toMatchObject({ sessionId });
    }
  });
  expect(snapshot).toMatchObject({ sessionId: null, goals: [], questions: [] });
  expect(replay).toEqual([]);
});

test('two ends within the last read still tell the client that the snapshot session ended', async () => {
  const room = await setup(false);
  const { host, guest, account, ids } = room;
  const { api } = await import('../../helpers/fixtures.ts');
  const path = '/api/rooms/' + ids.roomId;
  const replay: string[] = [];
  guest.on('room:snapshot', () => { replay.length = 0; });
  guest.on('goal:updated', () => replay.push('goal'));
  guest.on('session:ended', ({ sessionId }) => replay.push(sessionId));
  const snapshot = await interruptThreeReads(room, async read => {
    if (read < 3) {
      const goal = waitFor(guest, 'goal:updated');
      await host.timeout(5000).emitWithAck('goal:set', { ...ids, goals: [{ text: 'g' + read }] });
      await goal;
      return;
    }
    const first = waitFor(guest, 'session:ended');
    await host.timeout(5000).emitWithAck('room:leave', ids);
    await first;
    const second = waitFor(guest, 'session:ended');
    const requestId = crypto.randomUUID();
    await api.post(path + '/join').set(account.auth).send({ requestId }).expect(200);
    await api.delete('/api/library/entries/' + requestId).set(account.auth).expect(200);
    await second;
  });
  expect(snapshot.sessionId).toBe(ids.sessionId);
  expect(replay).toEqual([ids.sessionId]);
});

test('last read retains all 130 questions and the latest vote in last arrival order', async () => {
  const room = await setup(false);
  const { host, guest, ids } = room;
  const { rows } = await db.query<{ id: string }>(`INSERT INTO questions(room_id,session_id,body,is_anonymous)
    SELECT $1,$2,i::text,true FROM generate_series(1,130)i RETURNING id`, [ids.roomId, ids.sessionId]);
  const replay: string[] = [];
  guest.on('room:snapshot', () => { replay.length = 0; });
  guest.on('goal:updated', ({ goals }) => replay.push(goals[0].text));
  guest.on('question:updated', ({ question }) => replay.push(question.id + '/' + question.voteCount));
  await interruptThreeReads(room, async read => {
    const goal = waitFor(guest, 'goal:updated');
    await host.timeout(5000).emitWithAck('goal:set', { ...ids, goals: [{ text: 'g' + read }] });
    await goal;
    if (read !== 3) return;
    const vote = (questionId: string, vote: boolean) =>
      host.timeout(5000).emitWithAck('question:vote', { ...ids, questionId, vote });
    const delivered = waitFor(guest, 'question:updated', rows.length + 1);
    for (const { id } of rows) expect(await vote(id, true)).toEqual({ ok: true });
    expect(await vote(rows[1].id, false)).toEqual({ ok: true });
    await delivered;
  });
  expect(replay).toEqual(['g3', ...rows.filter((_, i) => i !== 1).map(row => row.id + '/1'), rows[1].id + '/0']);
});
