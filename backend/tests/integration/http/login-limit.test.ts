import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { createClient } from 'redis';
import { redisUrl } from '../../helpers/env.ts';
import { api, register } from '../../helpers/fixtures.ts';
import { restart } from '../../helpers/boot.ts';

const redis = createClient({ url: redisUrl });
beforeAll(async () => { await redis.connect(); });
afterAll(async () => { await redis.quit(); });
async function clean() {
  const keys = await redis.keys('login:*');
  if (keys.length) await redis.del(keys);
}
// The count also lives in the server process.
beforeEach(async () => { await clean(); await restart(); });
afterEach(clean);
const login = (data: object) => api.post('/api/auth/login').send(data);
const wrong = () => login({ email: 'unknown@example.test', password: 'no' });

test('only failures count and blocked attempts do not extend the window', async () => {
  const { credentials } = await register();
  await login({}).expect(400);
  for (let i = 0; i < 9; i++) await wrong().expect(401);
  await login(credentials).expect(200);
  await wrong().expect(401);
  const [key] = await redis.keys('login:*');
  expect(await redis.ttl(key)).toBeGreaterThan(890);
  expect(await redis.ttl(key)).toBeLessThanOrEqual(900);
  await redis.expire(key, 60);
  await login(credentials).expect(429, {
    ok: false, code: 'RATE_LIMITED', message: 'Too many failed logins. Try again later.',
  });
  expect(await redis.ttl(key)).toBeLessThanOrEqual(60);
  expect(await redis.ttl(key)).toBeGreaterThan(0);
});

test('parallel guesses share ten slots', async () => {
  const { credentials } = await register();
  const guess = () => login({ ...credentials, password: 'wrong' });
  const results = await Promise.all(Array.from({ length: 20 }, guess));
  expect(results.filter(r => r.status === 401)).toHaveLength(10);
  expect(results.filter(r => r.status === 429)).toHaveLength(10);
});

test('25 parallel correct passwords leave no failures behind', async () => {
  const { db } = await import('../../helpers/fixtures.ts');
  const { credentials, user } = await register();
  // Hold successful logins at the last_seen_at update until all 25 requests overlap.
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id]);
    let blocked = 0;
    const results = await Promise.all(Array.from({ length: 25 }, async () => {
      const response = await login({ ...credentials });
      if (response.status === 429 && ++blocked === 15) await lock.query('COMMIT');
      return response;
    }));
    expect(results.filter(r => r.status === 200)).toHaveLength(10);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
  await login(credentials).expect(200);
  expect(await redis.keys('login:*')).toEqual([]);
});

test('25 parallel wrong passwords retain exactly ten failed attempts', async () => {
  const { credentials } = await register();
  const guess = () => login({ ...credentials, password: 'wrong' });
  const results = await Promise.all(Array.from({ length: 25 }, guess));
  expect(results.filter(r => r.status === 401)).toHaveLength(10);
  expect(results.filter(r => r.status === 429)).toHaveLength(15);
  await login(credentials).expect(429);
  const [key] = await redis.keys('login:*');
  expect(await redis.get(key)).toBe('10');
});
