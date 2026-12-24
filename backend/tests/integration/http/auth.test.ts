import { test, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { createClient } from 'redis';
import { redisUrl } from '../../helpers/env.ts';
import { api, register, error, str, db } from '../../helpers/fixtures.ts';
import type { Response } from 'supertest';
const path = '/api/auth/';
function cookie(res: Response, clear = false) {
  const value = res.headers['set-cookie'][0];
  expect(value).toMatch(clear ? /^refresh_token=;/ : /^refresh_token=[^;]+; Max-Age=604800;/);
  expect(value).toContain('Path=/api/auth');
  expect(value).toContain('HttpOnly; SameSite=Lax');
  expect(value).not.toContain('Secure');
  return value.split(';')[0];
}
test('registration, login, refresh rotation and logout', async () => {
  const { credentials, res, user, auth } = await register();
  const { email, username } = credentials;
  expect(res.body).toEqual({
    ok: true,
    accessToken: str,
    user: {
      id: str,
      role: 'user',
      email,
      username,
      displayName: 'Ada',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=' + username,
      headline: 'Future-ready learner',
      level: 1,
    },
  });
  const initial = cookie(res);
  await api
    .get(path + 'me')
    .set(auth)
    .expect(200, { ok: true, user });
  const login = await api
    .post(path + 'login')
    .send(credentials)
    .expect(200);
  expect(login.body).toEqual({ ok: true, accessToken: str, user });
  const old = cookie(login);
  expect(old).not.toBe(initial);
  const refresh = (value: string) => api.post(path + 'refresh').set('Cookie', value);
  const rotated = await refresh(old).expect(200);
  expect(rotated.body).toEqual({ ok: true, accessToken: str, user });
  const next = cookie(rotated);
  expect(next).not.toBe(old);
  const invalid = error('Refresh session is no longer valid.');
  // End the grace of the old token.
  const redis = createClient({ url: redisUrl });
  await redis.connect();
  await redis.del('refresh:' + (jwt.decode(old.split('=')[1]) as { jti: string }).jti);
  await redis.quit();
  cookie(await refresh(old).expect(401, invalid), true);
  for (const value of [next, 'refresh_token=bad', '']) {
    cookie(
      await api
        .post(path + 'logout')
        .set('Cookie', value)
        .expect(200, { ok: true, message: 'Logged out successfully.' }),
      true,
    );
  }
  cookie(await refresh(next).expect(401, invalid), true);
  cookie(await refresh('').expect(401, error('Refresh token is required.')), true);
  cookie(await refresh('refresh_token=bad').expect(401, error('jwt malformed')), true);
  await db.query('DELETE FROM users WHERE id=$1', [user.id]);
  cookie(await refresh(initial).expect(401, error('User not found.')), true);
  await api
    .get(path + 'me')
    .set(auth)
    .expect(401, error('User not found.'));
});
test('auth errors', async () => {
  const { credentials } = await register();
  for (const action of ['register', 'login'])
    await api
      .post(path + action)
      .send({})
      .expect(400, error('Email and password are required.'));
  const post = (changes: object) => api.post(path + 'register').send({ ...credentials, ...changes });
  await post({ password: 'short' }).expect(400, error('Password must be at least 8 characters.'));
  await post({}).expect(409, error('Email is already registered.'));
  await post({ email: 'other@example.test' }).expect(409, error('Username is already taken.'));
  await api
    .post(path + 'login')
    .send({ ...credentials, password: 'wrong' })
    .expect(401, error('Invalid credentials.'));
  await api
    .get(path + 'me')
    .set('Authorization', 'Bearer bad')
    .expect(401, error('Invalid or expired access token.'));
  for (const route of [
    'auth/me',
    'topics/trending',
    'rooms',
    'rooms/knowledge-feed',
    ...['profile', 'metrics', 'feed', 'skill-tree', 'achievements', 'last-session'].map((p) => 'users/' + p),
  ])
    await api.get('/api/' + route).expect(401, error('Access token is required.'));
});
