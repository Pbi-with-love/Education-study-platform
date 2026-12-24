import pino from 'pino';
const lines: string[] = [];
const logger = pino({ base: null }, { write(line: string) { lines.push(line); } });
function errors() {
  const offset = lines.length;
  return () => lines.slice(offset).map(line => JSON.parse(line)).filter(line => line.level >= 50);
}
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createPool, type Database } from '../../../src/platform/db.ts';
import { databaseUrl } from '../../helpers/env.ts';

// The shapes these tests rely on:
//   recordEvents(tx, [{ type, roomId?, sessionId?, userId?, payload? }])
//   processEvents(pool, logger, { [type]: (event, tx) => Promise<void> })
//   event = { type, roomId, sessionId, userId, payload }
const events = () => import('../../../src/platform/events.ts');
const pool = createPool(databaseUrl, false);
type Seen = { type: string; roomId: string | null; sessionId: string | null; userId: string | null; payload: { n: number } };

beforeAll(() => pool.query('CREATE TABLE IF NOT EXISTS test_effects (n int)'));
beforeEach(async () => {
  vi.restoreAllMocks();
  await pool.query('TRUNCATE test_effects');
  await pool.query('DELETE FROM domain_events');
});
afterAll(async () => {
  await pool.query('DROP TABLE IF EXISTS test_effects');
  await pool.end();
});

const write = (n: number, tx: Database) => tx.query('INSERT INTO test_effects VALUES ($1)', [n]);
const effects = async () => (await pool.query('SELECT n FROM test_effects ORDER BY ctid')).rows.map((r) => r.n);
const rows = async () => (await pool.query(
  'SELECT type, processed_at, attempts, last_error FROM domain_events ORDER BY id')).rows;
const add = (type: string, from = 1, to = from) => pool.query(
  `INSERT INTO domain_events(type, payload)
   SELECT $1, jsonb_build_object('n', n) FROM generate_series($2::int, $3::int) n ORDER BY n`, [type, from, to]);
const ok = { 'test.ok': async (event: Seen, tx: Database) => { await write(event.payload.n, tx); } };
const fail = {
  'test.fail': async (event: Seen, tx: Database) => {
    await write(event.payload.n, tx);
    throw Error('boom in handler');
  },
};
const silence = () => errors();

test('the table and both indexes', async () => {
  const columns = (await pool.query(
    `SELECT column_name, data_type, is_nullable, column_default, is_identity
     FROM information_schema.columns WHERE table_name='domain_events'`)).rows;
  const by = Object.fromEntries(columns.map((c) => [c.column_name, c]));
  expect(Object.keys(by).sort()).toEqual(['attempts', 'created_at', 'id', 'last_error', 'payload',
    'processed_at', 'room_id', 'session_id', 'type', 'user_id']);
  expect(by.id).toMatchObject({ data_type: 'bigint', is_identity: 'YES' });
  expect(by.type.is_nullable).toBe('NO');
  for (const name of ['room_id', 'session_id', 'user_id'])
    expect(by[name]).toMatchObject({ data_type: 'uuid', is_nullable: 'YES' });
  expect(by.payload).toMatchObject({ data_type: 'jsonb', is_nullable: 'NO', column_default: "'{}'::jsonb" });
  expect(by.created_at).toMatchObject({ is_nullable: 'NO', column_default: 'clock_timestamp()' });
  expect(by.attempts).toMatchObject({ data_type: 'integer', is_nullable: 'NO', column_default: '0' });
  expect((await pool.query(
    "SELECT 1 FROM pg_constraint WHERE conrelid='domain_events'::regclass AND contype='f'")).rows).toEqual([]);
  const indexes = async (table: string) =>
    (await pool.query('SELECT indexdef FROM pg_indexes WHERE tablename=$1', [table])).rows.map((r) => r.indexdef);
  expect(await indexes('domain_events')).toContainEqual(
    expect.stringMatching(/\(id\) WHERE \(processed_at IS NULL\)$/));
  expect(await indexes('pomodoro_cycles')).toContainEqual(expect.stringMatching(/\(session_id\)$/));
});

test('recordEvents inserts a list in one statement, inside the transaction', async () => {
  const { recordEvents } = await events();
  await pool.query(`CREATE TABLE test_statements (n int);
    CREATE FUNCTION count_statement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      INSERT INTO test_statements VALUES (1); RETURN NULL; END $$;
    CREATE TRIGGER count_statement AFTER INSERT ON domain_events
    FOR EACH STATEMENT EXECUTE FUNCTION count_statement()`);
  const client = await pool.connect();
  try {
    const ids = { roomId: crypto.randomUUID(), sessionId: crypto.randomUUID(), userId: crypto.randomUUID() };
    await recordEvents(client, [
      { type: 'test.a', ...ids, payload: { n: 1 } },
      { type: 'test.b', sessionId: ids.sessionId, payload: { n: 2 } },
    ]);
    expect((await pool.query('SELECT count(*)::int AS n FROM test_statements')).rows[0].n).toBe(1);
    expect((await pool.query(
      'SELECT type, room_id, session_id, user_id, payload FROM domain_events ORDER BY id')).rows).toEqual([
      { type: 'test.a', room_id: ids.roomId, session_id: ids.sessionId, user_id: ids.userId, payload: { n: 1 } },
      { type: 'test.b', room_id: null, session_id: ids.sessionId, user_id: null, payload: { n: 2 } },
    ]);
    await recordEvents(client, []);
    await client.query('BEGIN');
    await recordEvents(client, [{ type: 'test.c' }]);
    await client.query('ROLLBACK');
    expect(await rows()).toHaveLength(2);
  } finally {
    client.release();
    await pool.query('DROP FUNCTION count_statement() CASCADE; DROP TABLE test_statements');
  }
});

test('events are handled in id order, with their ids and payload', async () => {
  const { processEvents } = await events();
  const roomId = crypto.randomUUID(), sessionId = crypto.randomUUID(), userId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO domain_events(type, room_id, session_id, user_id, payload)
     VALUES ('test.ok',$1,$2,$3,'{"n":3}')`, [roomId, sessionId, userId]);
  await add('test.ok', 1, 2);
  // An update moves the first row to the end of the table, so only ORDER BY id keeps the order.
  await pool.query("UPDATE domain_events SET attempts=0 WHERE payload->>'n'='3'");
  const seen: Seen[] = [];
  await processEvents(pool, logger, {
    'test.ok': async (event: Seen) => { seen.push(event); },
  });
  expect(seen.map((e) => e.payload.n)).toEqual([3, 1, 2]);
  expect(seen[0]).toMatchObject({ type: 'test.ok', roomId, sessionId, userId });
  expect((await rows()).every((r) => r.processed_at)).toBe(true);
  await processEvents(pool, logger, ok);
  expect(await effects()).toEqual([]);
});

test('one failing event among three leaves no writes and does not stop the others', async () => {
  const { processEvents } = await events();
  const log = silence();
  await add('test.ok', 1);
  await add('test.fail', 2);
  await add('test.ok', 3);
  const id = (await pool.query("SELECT id FROM domain_events WHERE type='test.fail'")).rows[0].id;
  await processEvents(pool, logger, { ...ok, ...fail });
  expect(await effects()).toEqual([1, 3]);
  expect(await rows()).toEqual([
    { type: 'test.ok', processed_at: expect.any(Date), attempts: 0, last_error: null },
    { type: 'test.fail', processed_at: null, attempts: 1, last_error: expect.stringContaining('boom in handler') },
    { type: 'test.ok', processed_at: expect.any(Date), attempts: 0, last_error: null },
  ]);
  expect(log().map(line => line.msg))
    .toEqual([expect.stringContaining('[event test.fail ' + id + ']')]);
});

test('given up after 5 runs, and tried again after attempts is set to 0', async () => {
  const { processEvents } = await events();
  const log = silence();
  await add('test.fail');
  for (let run = 1; run <= 5; run++) {
    await processEvents(pool, logger, fail);
    expect((await rows())[0].attempts).toBe(run);
  }
  const lines = log().map(line => line.msg);
  expect(lines).toHaveLength(5);
  expect(lines[4]).toMatch(/giving up|gave up|given up/i);
  expect(lines.slice(0, 4).join()).not.toMatch(/giving up|gave up|given up/i);
  await processEvents(pool, logger, fail);
  expect((await rows())[0]).toMatchObject({ attempts: 5, processed_at: null });
  expect(log()).toHaveLength(5);
  await pool.query('UPDATE domain_events SET attempts=0');
  await processEvents(pool, logger, { 'test.fail': ok['test.ok'] });
  expect((await rows())[0].processed_at).toBeInstanceOf(Date);
  expect(await effects()).toEqual([1]);
});

test('an event without a handler is marked as processed', async () => {
  const { processEvents } = await events();
  await add('test.nobody');
  await processEvents(pool, logger, ok);
  expect((await rows())[0]).toMatchObject({ processed_at: expect.any(Date), attempts: 0 });
});

test('one run handles at most 100 events', async () => {
  const { processEvents } = await events();
  await add('test.ok', 1, 130);
  await processEvents(pool, logger, ok);
  expect(await effects()).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  await processEvents(pool, logger, ok);
  expect(await effects()).toHaveLength(130);
});

test('an event locked by another client is skipped', async () => {
  const { processEvents } = await events();
  await add('test.ok', 1, 2);
  const locker = await pool.connect();
  try {
    await locker.query('BEGIN');
    await locker.query("SELECT id FROM domain_events WHERE payload->>'n'='1' FOR UPDATE");
    await processEvents(pool, logger, ok);
    expect(await effects()).toEqual([2]);
    await locker.query('COMMIT');
  } finally {
    locker.release();
  }
  await processEvents(pool, logger, ok);
  expect(await effects()).toEqual([2, 1]);
});

test('two runs at the same time handle each event once', async () => {
  const { processEvents } = await events();
  await add('test.ok', 1, 40);
  await Promise.all([processEvents(pool, logger, ok), processEvents(pool, logger, ok)]);
  expect((await effects()).sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
});

test('an event written by a handler is handled', async () => {
  const { processEvents, recordEvents } = await events();
  await add('test.first');
  const handlers = {
    ...ok,
    'test.first': async (_: Seen, tx: Database) => { await recordEvents(tx, [{ type: 'test.ok', payload: { n: 2 } }]); },
  };
  await processEvents(pool, logger, handlers);
  await processEvents(pool, logger, handlers);
  expect(await effects()).toEqual([2]);
  expect((await rows()).every((r) => r.processed_at)).toBe(true);
});

test('platform/events.ts names no event type and no module', () => {
  const source = readFileSync('src/platform/events.ts', 'utf8');
  expect(source).not.toMatch(/session\.(joined|left|ended)|focus\.completed/);
  expect(source).not.toMatch(/modules\//);
});
