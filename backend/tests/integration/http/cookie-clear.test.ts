import { expect, test } from 'vitest';
import { api } from '../../helpers/fixtures.ts';

test.each(['logout', 'refresh'])('%s clears the cookie without Max-Age', async (action) => {
  const res = await api.post('/api/auth/' + action).expect(action === 'logout' ? 200 : 401);
  const cookie = res.headers['set-cookie'][0];
  expect(cookie).toMatch(/^refresh_token=;/);
  expect(cookie).not.toContain('Max-Age');
  expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
});
