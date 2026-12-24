import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import pg from 'pg';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { databaseUrl, redisUrl } from '../../helpers/env.ts';

// A missing client error listener must kill only the child, never the Vitest worker.
test.each(['idle', 'blocked'])('connection lost while %s in a transaction', async (mode) => {
  const { stdout, stderr } = await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', `
    import pg from 'pg';
    import { createPool, transactional } from './src/platform/db.ts';
    const pool = createPool(process.env.DATABASE_URL, false);
    const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    const repo = transactional(pool, () => ({}));
    let pid;
    let discarded = false;
    pool.once('release', (error) => { discarded = error instanceof Error; });
    const original = Error('work failed');
    const failure = await repo.transaction(async (_, tx) => {
      pid = (await tx.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      if (process.env.MODE === 'idle') {
        const ended = new Promise(resolve => tx.once('end', resolve));
        await control.query('SELECT pg_terminate_backend($1)', [pid]);
        await ended;
        throw original;
      }
      await control.query('SELECT pg_advisory_lock($1)', [pid]);
      const blocked = tx.query('SELECT pg_advisory_xact_lock($1)', [pid]);
      while (true) {
        const { rows } = await control.query(
          'SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS waiting', [pid]);
        if (rows[0].waiting) break;
      }
      await Promise.all([blocked, control.query('SELECT pg_terminate_backend($1)', [pid])]);
    }).catch(error => error);
    const next = await pool.query('SELECT pg_backend_pid() <> $1 AS replaced', [pid]);
    console.log(JSON.stringify({
      discarded, replaced: next.rows[0].replaced,
      preserved: process.env.MODE === 'idle' ? failure === original : failure.code === '57P01',
    }));
    await pool.end();
    await control.end();
  `], { timeout: 8000, env: { ...process.env, DATABASE_URL: databaseUrl, MODE: mode } });
  expect(JSON.parse(stdout)).toEqual({ discarded: true, replaced: true, preserved: true });
  expect(stderr.trim().split('\n')).toHaveLength(1);
  expect(stderr.trim()).not.toBe('');
  expect(stderr).not.toMatch(/postgres:\/\/|127\.0\.0\.1|education_online_test/);
});

test('terminating an HTTP join waiting on a room lock returns 500 and the next join succeeds', async () => {
  const host = '127.0.0.1';
  const probe = createServer().listen(0, host);
  await once(probe, 'listening');
  const address = probe.address();
  if (!address || typeof address === 'string') throw Error('missing port');
  probe.close();
  await once(probe, 'close');
  const locker = new pg.Client({ connectionString: databaseUrl });
  await locker.connect();
  const child = spawn(process.execPath, ['src/server.ts'], {
    env: { ...process.env, HOST: host, PORT: String(address.port), DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl, JWT_ACCESS_SECRET: 'test-access', JWT_REFRESH_SECRET: 'test-refresh' },
  });
  const exit = once(child, 'exit');
  const api = request('http://' + host + ':' + address.port);
  try {
    await vi.waitFor(async () => { await api.get('/health').expect(200); }, 5000);
    const username = 'u' + crypto.randomUUID().slice(0, 8);
    const account = await api.post('/api/auth/register')
      .send({ username, email: username + '@example.test', password: 'password' }).expect(201);
    const auth = { Authorization: 'Bearer ' + account.body.accessToken };
    const room = await api.post('/api/rooms').set(auth).send({ title: 'Locked' }).expect(201);
    const id = room.body.room.id;
    const join = () => api.post('/api/rooms/' + id + '/join').set(auth);
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM study_rooms WHERE id=$1 FOR UPDATE', [id]);
    const pending = join().then((res) => res.status, () => 'connection lost');
    const pid = await vi.waitFor(async () => {
      const result = await locker.query(`SELECT pid FROM pg_stat_activity
        WHERE datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`);
      expect(result.rowCount).toBe(1);
      return result.rows[0].pid;
    }, 3000);
    await locker.query('SELECT pg_terminate_backend($1)', [pid]);
    expect(await pending).toBe(500);
    await locker.query('ROLLBACK');
    await join().expect(200);
    expect(child.exitCode).toBeNull();
  } finally {
    await locker.end();
    if (child.exitCode === null) child.kill('SIGTERM');
    await exit;
  }
});
