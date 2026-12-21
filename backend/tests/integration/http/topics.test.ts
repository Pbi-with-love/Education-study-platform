import { test, expect } from 'vitest';
import { api, register, createRoom, str } from '../../helpers/fixtures.ts';
test('trending topic counts', async () => {
  const host = await register();
  await createRoom(host, 'Sorting');
  const res = await api.get('/api/topics/trending').set(host.auth).expect(200);
  expect(res.body).toEqual({
    ok: true,
    topics: expect.arrayContaining([
      {
        id: str,
        name: 'Sorting',
        category: 'programming',
        slug: 'sorting',
        levelHint: null,
        roomCount: 1,
        learnerCount: 1,
      },
    ]),
  });
});
