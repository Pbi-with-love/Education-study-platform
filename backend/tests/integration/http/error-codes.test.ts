import { beforeAll, expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';

let host: Awaited<ReturnType<typeof register>>, guest: typeof host, path: string;
beforeAll(async () => {
  host = await register();
  guest = await register();
  path = '/api/rooms/' + (await createRoom(host)).id;
});
const signup = () => api.post('/api/auth/register');
test.each([
  ['INVALID_INPUT', 400, () => signup().send({})],
  ['UNAUTHENTICATED', 401, () => api.get('/api/auth/me')],
  ['INVALID_CREDENTIALS', 401, () => api.post('/api/auth/login').send({ email: 'absent', password: 'a' })],
  ['EMAIL_TAKEN', 409, () => signup().send(host.credentials)],
  ['USERNAME_TAKEN', 409, () => signup().send({ ...host.credentials, email: crypto.randomUUID() })],
  ['ROOM_NOT_FOUND', 404, () => api.post('/api/rooms/' + crypto.randomUUID() + '/join').set(host.auth)],
  ['NOT_HOST', 403, () => api.post(path + '/close').set(guest.auth)],
  ['ROOM_CLOSED', 409, async () => {
    await api.post(path + '/close').set(host.auth).expect(200);
    return api.post(path + '/join').set(guest.auth);
  }],
  ['USER_NOT_FOUND', 404, async () => {
    await db.query('DELETE FROM user_profiles WHERE user_id=$1', [guest.user.id]);
    return api.put('/api/users/profile').set(guest.auth).send({});
  }],
] as const)('%s', async (code, status, run) => {
  const res = await run();
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ ok: false, code, message: expect.any(String) });
});
