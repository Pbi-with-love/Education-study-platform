import { beforeAll, expect, test } from 'vitest';
import { api, register } from '../../helpers/fixtures.ts';

let auth: { Authorization: string };
beforeAll(async () => { auth = (await register()).auth; });
const credentials = { email: 'validation', password: 'password' };
const long = 'a'.repeat(161);
const room = '/rooms/' + crypto.randomUUID();
const cases: [string, unknown[]][] = [
  ['/auth/register', [{}, { ...credentials, email: 1 }, { ...credentials, password: [] },
    { ...credentials, username: long }, { ...credentials, displayName: long }]],
  ['/auth/login', [{}, { email: 1, password: 'a' }, { email: 'a', password: false }]],
  ['/rooms', [{}, { title: 1 }, { title: long }, { title: 'a', topic: long },
    { title: 'a', description: 1 }, { title: 'a', roomType: 'party' },
    { title: 'a', difficultyLevel: 'expert' }]],
  ['/users/profile', [{ username: long }, { displayName: long }, { bio: 1 }, { headline: long }]],
  [room + '/leave', [{}, { sessionId: 1 }, { sessionId: 'bad' }]],
  [room + '/join', []],
  [room + '/close', []],
];
for (const [path, bodies] of cases) {
  for (const body of [...bodies, null, []]) {
    test(path + ' rejects ' + JSON.stringify(body), async () => {
      const req = path === '/users/profile' ? api.put('/api' + path) : api.post('/api' + path);
      const res = await req.set(auth).type('json').send(JSON.stringify(body)).expect(400);
      expect(res.body).toEqual({ ok: false, code: 'INVALID_INPUT', message: expect.any(String) });
    });
  }
}
test.each(['join', 'leave', 'close'])('%s checks auth before roomId', async (action) => {
  const post = () => api.post('/api/rooms/bad/' + action);
  await post().expect(401);
  const res = await post().set(auth).send({ sessionId: crypto.randomUUID() }).expect(400);
  expect(res.body).toMatchObject({ code: 'INVALID_INPUT', message: expect.stringMatching(/roomId/i) });
});
test('parser errors use a fixed message', async () => {
  for (const [body, status] of [['{', 400], [JSON.stringify({ bio: long.repeat(1000) }), 413]] as const)
    await api.put('/api/users/profile').set(auth).type('json').send(body)
      .expect(status, { ok: false, code: 'INVALID_INPUT', message: 'Invalid request body.' });
});
test('missing bodies and trimmed titles', async () => {
  await api.post('/api/auth/login').expect(400, {
    ok: false, code: 'INVALID_INPUT', message: 'Email and password are required.',
  });
  await api.put('/api/users/profile').set(auth).expect(200);
  const res = await api.post('/api/rooms').set(auth).send({ title: '  Study  ' }).expect(201);
  expect(res.body.room.title).toBe('Study');
});
