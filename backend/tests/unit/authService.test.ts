import { expect, test, vi } from 'vitest';
import type { Response } from 'express';
import { createAuthService } from '../../src/services/authService.ts';
import { rows, fake } from './fakes.ts';
test('authentication looks up the signed subject and returns the active profile', async () => {
  const profile = {
    id: 'u',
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
    tokens: fake({ verifyAccessToken: () => ({ sub: 'u' }) }),
  });
  expect(await auth.authenticate('token')).toEqual(profile);
  expect(activeUser).toHaveBeenCalledWith('u');
  expect(await auth.getMe(profile)).toEqual({
    ok: true,
    user: {
      id: 'u',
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
  const auth = createAuthService({ repo: fake({ byEmail: () => rows<never>() }), tokens: fake({}) });
  const res = fake<Response>({});
  await expect(auth.registerUser(res, { email: 'a', password: 'short' })).rejects.toMatchObject({
    status: 400,
  });
  await expect(auth.loginUser(res, { email: 'a', password: 'password' })).rejects.toMatchObject({
    status: 401,
    message: 'Invalid credentials.',
  });
});
