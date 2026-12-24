import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { createClient } from 'redis';
import { redisUrl } from '../../helpers/env.ts';
import { api, register } from '../../helpers/fixtures.ts';

const redis = createClient({ url: redisUrl });
beforeAll(async () => { await redis.connect(); });
afterAll(async () => { await redis.quit(); });
async function clean() {
  const keys = await redis.keys('login:*');
  if (keys.length) await redis.del(keys);
}
beforeEach(clean);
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
