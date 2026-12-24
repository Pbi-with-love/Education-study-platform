import { once } from 'node:events';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import type { Worker } from 'node:worker_threads';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createClient } from 'redis';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { restart } from '../../helpers/boot.ts';
import { redisUrl } from '../../helpers/env.ts';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createRedis, withDeadline } from '../../../src/platform/redis.ts';
import { errorHandler } from '../../../src/platform/http.ts';

const spies = vi.hoisted(() => ({
  disconnects: [] as { mock: { calls: unknown[] } }[],
  exited: new Set<Worker>(),
  onJob: undefined as ((worker: Worker) => void) | undefined,
}));
vi.mock('redis', async (original) => {
  const real = await original<typeof import('redis')>();
  return {
    ...real,
    createClient(options: Parameters<typeof real.createClient>[0]) {
      const client = real.createClient(options);
      spies.disconnects.push(vi.spyOn(client, 'disconnect'));
      return client;
    },
  };
});
vi.mock('node:worker_threads', async (original) => {
  const real = await original<typeof import('node:worker_threads')>();
  class Recorded extends real.Worker {
    constructor(...args: ConstructorParameters<typeof real.Worker>) {
      super(...args);
      this.once('exit', () => spies.exited.add(this));
    }
    postMessage(...args: Parameters<Worker['postMessage']>) {
      spies.onJob?.(this);
      super.postMessage(...args);
    }
  }
  return { ...real, Worker: Recorded };
});

const auth = '/api/auth';
const redis = createClient({ url: redisUrl });
beforeAll(async () => { await redis.connect(); });
afterAll(async () => { await redis.quit(); });
async function clean() {
  const keys = await redis.keys('login:*');
  if (keys.length) await redis.del(keys);
}
beforeEach(clean);
afterEach(async () => {
  spies.onJob = undefined;
  vi.restoreAllMocks();
  await clean();
});

async function application(ensureRedis: ReturnType<typeof createRedis>) {
  const { config } = await import('../../../src/platform/config.ts');
  const { authRoutes } = createIdentityModule({ pool: db, config, ensureRedis });
  const app = express();
  app.use(auth, express.json(), cookieParser(), authRoutes, errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

// Holds the event loop for `ms` in every turn until the returned function is called.
function block(ms: number) {
  let stopped = false;
  const turn = () => {
    const until = performance.now() + ms;
    while (performance.now() < until);
    if (!stopped) setImmediate(turn);
  };
  setImmediate(turn);
  return () => { stopped = true; };
}

test('ten parallel logins leave the event loop free', async () => {
  const { credentials } = await register();
  const ensure = createRedis(redisUrl);
  await ensure();
  const server = await application(ensure);
  const delay = monitorEventLoopDelay({ resolution: 10 });
  try {
    delay.enable();
    const results = await Promise.all(Array.from({ length: 10 }, () =>
      request(server).post(auth + '/login').send(credentials)));
    delay.disable();
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200));
    console.info(`longest event loop delay: ${Math.round(delay.max / 1e6)} ms`);
    expect(delay.max / 1e6).toBeLessThan(300);
  } finally {
    delay.disable();
    server.close();
    await ensure.close?.();
  }
});

async function burst(server: Awaited<ReturnType<typeof application>>, credentials: { email: string }) {
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    request(server).post(auth + '/login').send({ ...credentials, password: 'wrong' })));
  expect(results.filter((r) => r.status === 401)).toHaveLength(10);
  expect(results.filter((r) => r.status === 429)).toHaveLength(10);
}

test.each(['up', 'down'])('20 parallel wrong passwords get ten tries with Redis %s', async (state) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { credentials } = await register();
  const ensure = createRedis(redisUrl);
  await ensure();
  const server = await application(state === 'up' ? ensure : async () => { throw Error('Redis unavailable'); });
  try {
    await burst(server, credentials);
    await request(server).post(auth + '/login').send(credentials).expect(429);
  } finally {
    server.close();
    await ensure.close?.();
    log.mockRestore();
  }
});

test('Redis lost during a burst still allows ten tries, and stays blocked when it returns', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { credentials } = await register();
  const ensure = createRedis(redisUrl);
  const client = await ensure();
  let calls = 0;
  let down = false;
  const server = await application(async () => {
    if (++calls === 6) {
      down = true;
      await client.disconnect();
    }
    if (down) throw Error('Redis unavailable');
    return ensure();
  });
  try {
    await burst(server, credentials);
    down = false;
    await request(server).post(auth + '/login').send(credentials).expect(429);
  } finally {
    server.close();
    await ensure.close?.();
  }
}, 30_000);

test('a count of ten in Redis alone blocks the next login', async () => {
  const { credentials } = await register();
  const ensure = createRedis(redisUrl);
  await ensure();
  const server = await application(ensure);
  try {
    await request(server).post(auth + '/login').send({ ...credentials, password: 'wrong' }).expect(401);
    const [key] = await redis.keys('login:*');
    await redis.set(key, '10', { KEEPTTL: true });
    await request(server).post(auth + '/login').send(credentials).expect(429);
  } finally {
    server.close();
    await ensure.close?.();
  }
});

test('a slow event loop does not drop a Redis connection', async () => {
  const ensure = createRedis(redisUrl);
  const disconnect = spies.disconnects.at(-1)!;
  const release = block(400);
  try {
    const client = await ensure();
    expect(await withDeadline(client, client.ping())).toBe('PONG');
    expect(disconnect.mock.calls).toHaveLength(0);
  } finally {
    release();
    await ensure.close?.();
  }
}, 20_000);

test('one long block spends one turn of the Redis deadline', async () => {
  const disconnect = vi.fn(async () => {});
  // A reply that needs a few more turns of the loop after the block.
  const reply = new Promise<string>((resolve) => {
    let turns = 5;
    const next = () => (turns-- ? setImmediate(next) : resolve('late'));
    setImmediate(next);
  });
  const result = withDeadline({ isReady: true, disconnect }, reply);
  const until = performance.now() + 1500;
  while (performance.now() < until);
  await expect(result).resolves.toBe('late');
  expect(disconnect).not.toHaveBeenCalled();
});

test('stop() lets a running login finish and then ends the worker', async () => {
  const { credentials } = await register();
  const job = new Promise<Worker>((resolve) => { spies.onJob = resolve; });
  const login = api.post(auth + '/login').send(credentials).then((res) => res);
  const worker = await Promise.race([job, login.then(() => undefined)]);
  expect(worker, 'the login used no password worker').toBeDefined();
  await restart();
  expect((await login).status).toBe(200);
  expect(spies.exited.has(worker!)).toBe(true);
});
