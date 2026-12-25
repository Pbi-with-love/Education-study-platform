import { expect, test, vi } from 'vitest';
import { createAuthService } from '../../src/modules/identity/services/service.ts';
import { rows, fake } from './fakes.ts';
test('authentication looks up the signed subject and returns the active profile', async () => {
  const profile = {
    id: 'u',
    role: 'user' as const,
    email: 'a@example.org',
    username: 'a',
    display_name: 'A',
    avatar_url: null,
    headline: null,
    level: 1,
  };
  const activeUser = vi.fn(() => rows(profile));
  const auth = createAuthService({
    repo: fake({ activeUser }),
    passwords: fake({}),
    tokens: fake({ verifyAccessToken: () => ({ sub: 'u' }) }),
  });
  expect(await auth.authenticate('token')).toEqual(profile);
  expect(activeUser).toHaveBeenCalledWith('u');
  expect(await auth.getMe(profile)).toEqual({
    ok: true,
    user: {
      id: 'u',
      role: 'user',
      email: profile.email,
      username: 'a',
      displayName: 'A',
      avatarUrl: null,
      headline: null,
      level: 1,
    },
  });
});
test('rejects short passwords and missing accounts', async () => {
  const auth = createAuthService({ repo: fake({ byEmail: () => rows<never>() }), tokens: fake({}), passwords: fake({}) });
  await expect(auth.registerUser({ email: 'a', password: 'short' })).rejects.toMatchObject({
    status: 400,
  });
  await expect(auth.loginUser({ email: 'a', password: 'password' })).rejects.toMatchObject({
    status: 401,
    message: 'Invalid credentials.',
  });
});
