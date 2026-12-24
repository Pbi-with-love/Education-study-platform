import { test, expect } from 'vitest';
import { api, iso } from '../../helpers/fixtures.ts';
test('health and database probes', async () => {
  expect((await api.get('/health').expect(200)).body).toEqual({
    ok: true,
    service: 'education-online-backend',
    timestamp: iso,
  });
  expect((await api.get('/health/db').expect(200)).body).toEqual({
    ok: true,
    database: new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1),
    time: iso,
  });
});
