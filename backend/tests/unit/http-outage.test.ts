import pino from 'pino';
const lines: string[] = [];
const logger = pino({ base: null }, { write(line: string) { lines.push(line); } });
function errors() {
  const offset = lines.length;
  return () => lines.slice(offset).map(line => JSON.parse(line)).filter(line => line.level >= 50);
}
import { afterEach, expect, test, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createRedis } from '../../src/platform/redis.ts';
import { errorHandler } from '../../src/platform/http.ts';
import { createHttp } from '../../src/modules/identity/routes/http.ts';
import { createAuthService, type AuthService } from '../../src/modules/identity/services/service.ts';
import { fake, rows } from './fakes.ts';

afterEach(() => { vi.restoreAllMocks(); });
test('an unavailable Redis rejects promptly without an unhandled error', async () => {
  const ensure = createRedis('redis://127.0.0.1:1', logger);
  await expect(ensure()).rejects.toThrow();
}, 1500);

test('unexpected errors are logged and hidden', async () => {
  const log = errors();
  const app = express();
  app.get('/', () => { throw Error('private'); });
  app.use(errorHandler(logger));
  await request(app).get('/').expect(500, {
    ok: false, code: 'INTERNAL', message: 'Something went wrong.',
  });
  expect(log().length).toBeGreaterThan(0);
});

const credentials = { email: 'a', password: 'password' };
const user = {
  id: 'u', role: 'user' as const, email: 'a', username: 'name', display_name: 'name', avatar_url: null,
  headline: null, level: 1, password_hash: bcrypt.hashSync(credentials.password, 4),
};
function outage() {
  const down = vi.fn(async () => { throw Error('redis unavailable'); });
  const auth = createAuthService({ logger,
    passwords: {
      hash: (password: string) => bcrypt.hash(password, 4),
      compare: (password: string, hash: string) => bcrypt.compare(password, hash),
      close: async () => {},
    },
    repo: fake({
      byEmail: () => rows(user),
      touch: () => rows(),
      transaction: async work => work(fake({
        existingEmail: () => rows(), existingUsername: () => rows(),
        insertUser: () => rows(user), insertProfile: () => rows(user), insertSettings: () => rows(),
      }), fake({})),
    }),
    tokens: fake({
      signAccessToken: () => 'access', issueRefreshToken: down,
      verifyRefreshToken: () => ({ sub: 'u', jti: 'id' }), findRefreshSession: down,
    }),
  });
  const routes: (service: AuthService, profile: Parameters<typeof createHttp>[1], secure: boolean,
    ensure: ReturnType<typeof createRedis>) => ReturnType<typeof createHttp> = createHttp;
  const app = express();
  app.use(express.json(), cookieParser(), routes(auth, fake({}), false, down).authRoutes, errorHandler(logger));
  return { api: request(app), down };
}
test.each(['login', 'register'])('%s works without Redis', async (action) => {
  const log = errors();
  const { api, down } = outage();
  const res = await api.post('/' + action).send(credentials).expect(action === 'login' ? 200 : 201);
  expect(res.body.accessToken).toBe('access');
  expect(res.headers['set-cookie']).toBeUndefined();
  expect(down).toHaveBeenCalledTimes(action === 'login' ? 2 : 1);
  expect(log().length).toBeGreaterThan(0);
}, 3000);
test('refresh keeps its cookie during an outage', async () => {
  const { api } = outage();
  const res = await api.post('/refresh').set('Cookie', 'refresh_token=token').expect(500);
  expect(res.headers['set-cookie']).toBeUndefined();
  expect(res.body.code).toBe('INTERNAL');
});
