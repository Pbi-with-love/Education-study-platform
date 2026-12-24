import pino from 'pino';
const logger = pino({ level: 'silent' });
import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { db, register } from '../../helpers/fixtures.ts';
import { redisUrl } from '../../helpers/env.ts';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createRedis } from '../../../src/platform/redis.ts';
import { errorHandler } from '../../../src/platform/http.ts';

const auth = '/api/auth';
async function application(ensureRedis: ReturnType<typeof createRedis>) {
  const { config } = await import('../../../src/platform/config.ts');
  const { authRoutes } = createIdentityModule({ logger, pool: db, config, ensureRedis });
  const app = express();
  app.use(auth, express.json(), cookieParser(), authRoutes, errorHandler(logger));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

test.each(['login', 'register'])('%s during an outage removes the previous account cookie', async (action) => {
  const first = await register();
  const second = action === 'login' ? (await register()).credentials
    : { email: crypto.randomUUID() + '@example.test', password: 'password' };
  const ensure = createRedis(redisUrl, logger);
  const redis = await ensure();
  let down = false;
  const server = await application(async () => {
    if (down) throw Error('Redis unavailable');
    return ensure();
  });
  const browser = request.agent(server);
  try {
    await browser.post(auth + '/login').send(first.credentials).expect(200);
    const initial = await browser.post(auth + '/refresh').expect(200);
    expect(initial.body.user.id).toBe(first.user.id);
    down = true;
    const res = await browser.post(auth + '/' + action).send(second).expect(action === 'login' ? 200 : 201);
    expect(res.body.user.email).toBe(second.email);
    down = false;
    await browser.post(auth + '/refresh').expect(401);
    expect(res.headers['set-cookie'][0]).toMatch(/^refresh_token=; Path=\/api\/auth; Expires=Thu, 01 Jan 1970/);
  } finally {
    server.close();
    await redis.quit();
  }
});

test.each(['login', 'refresh'])('%s times out on a silent connection and recovers', async (action) => {
  const { credentials, res } = await register();
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  const target = new URL(redisUrl);
  let upstream: Socket;
  let silent = false;
  const proxy = createServer(client => {
    upstream = connect(Number(target.port), target.hostname);
    client.on('error', () => {}); // late replies to a dropped connection
    client.pipe(upstream).pipe(client);
    if (silent) upstream.pause();
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address();
  if (!address || typeof address === 'string') throw Error('No proxy port');
  const local = new URL(redisUrl);
  local.port = String(address.port);
  const ensure = createRedis(local.href, logger);
  const redis = await ensure();
  const server = await application(ensure);
  const api = request(server);
  const post = () => action === 'login'
    ? api.post(auth + '/login').send(credentials)
    : api.post(auth + '/refresh').set('Cookie', cookie);
  try {
    // Hold responses on this test's connection only, after the Redis handshake.
    silent = true;
    upstream!.pause();
    const result = await post().timeout(3000).expect(action === 'login' ? 200 : 500);
    expect(result.headers['set-cookie']).toBeUndefined();
    if (action === 'login') expect(result.body.accessToken).toEqual(expect.any(String));
    else expect(result.body.code).toBe('INTERNAL');
    silent = false;
    upstream!.resume();
    const recovered = await post().timeout(3000).expect(200);
    expect(recovered.headers['set-cookie'][0]).toMatch(/^refresh_token=[^;]+;/);
  } finally {
    upstream!.resume();
    server.close();
    await redis.quit();
    proxy.close();
  }
});

async function silenceable() {
  const target = new URL(redisUrl);
  const clients: Socket[] = [];
  const upstreams: Socket[] = [];
  const proxy = createServer(client => {
    const upstream = connect(Number(target.port), target.hostname);
    clients.push(client);
    upstreams.push(upstream);
    client.on('error', () => upstream.destroy());
    client.pipe(upstream).pipe(client);
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address();
  if (!address || typeof address === 'string') throw Error('No proxy port');
  const local = new URL(redisUrl);
  local.port = String(address.port);
  const ensure = createRedis(local.href, logger);
  const redis = await ensure();
  const unhandled: unknown[] = [];
  const record = (reason: unknown) => { unhandled.push(reason); };
  process.on('unhandledRejection', record);
  return {
    ensure, redis, upstreams, unhandled,
    async close() {
      process.off('unhandledRejection', record);
      if (redis.isOpen) await redis.disconnect();
      [...clients, ...upstreams].forEach(socket => socket.destroy());
      proxy.close();
    },
  };
}

// The connection goes silent for one lone login: before the count, before the tokens, before the release.
test.each(['count', 'login', 'release'])('lone login answers in time when Redis goes silent before the %s', async (step) => {
  const { credentials } = await register();
  const { ensure, redis, upstreams, unhandled, close } = await silenceable();
  const silence = () => { upstreams[0].pause(); };
  let calls = 0;
  const server = await application(async () => {
    const call = ++calls;
    const client = await ensure();
    // Call 1 is the limiter (ping already answered), call 2 the token store.
    if (step === 'count' && call === 1) silence();
    if (step === 'login' && call === 2) silence();
    return client;
  });
  if (step === 'release') {
    const release = redis.eval.bind(redis);
    vi.spyOn(redis, 'eval').mockImplementationOnce((...args) => { silence(); return release(...args); });
  }
  try {
    const res = await request(server).post(auth + '/login').send(credentials).timeout(3000).expect(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(unhandled).toEqual([]);
  } finally {
    server.close();
    await close();
  }
});

test('a connection that never answers again is dropped once and replaced', async () => {
  const { res } = await register();
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  const { ensure, redis, upstreams, unhandled, close } = await silenceable();
  const server = await application(ensure);
  const refresh = () => request(server).post(auth + '/refresh').set('Cookie', cookie).timeout(3000);
  const disconnect = vi.spyOn(redis, 'disconnect');
  try {
    upstreams[0].pause();
    await Promise.all(Array.from({ length: 5 }, () => refresh().expect(500)));
    expect(disconnect).toHaveBeenCalledTimes(1);
    const recovered = await refresh().expect(200);
    expect(recovered.headers['set-cookie'][0]).toMatch(/^refresh_token=[^;]+;/);
    expect(upstreams).toHaveLength(2);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
  } finally {
    server.close();
    await close();
  }
});

// Connections whose number is in `mute` are accepted and never answered.
test.each([
  { when: 'a reconnect', mute: [2], silenceFirst: true },
  { when: 'boot', mute: [1], silenceFirst: false },
])('a silent handshake at $when is dropped and the next connection works', async ({ mute, silenceFirst }) => {
  const { res } = await register();
  let cookie = res.headers['set-cookie'][0].split(';')[0];
  const target = new URL(redisUrl);
  const sockets: Socket[] = [];
  let connections = 0;
  let first: Socket | undefined;
  const proxy = createServer(client => {
    sockets.push(client);
    client.on('error', () => {});
    if (mute.includes(++connections)) return void client.resume();
    const upstream = connect(Number(target.port), target.hostname);
    sockets.push(upstream);
    first ??= upstream;
    client.pipe(upstream).pipe(client);
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address();
  if (!address || typeof address === 'string') throw Error('No proxy port');
  const local = new URL(redisUrl);
  local.port = String(address.port);
  const ensure = createRedis(local.href, logger);
  let client: Awaited<ReturnType<typeof ensure>> | undefined;
  const server = await application(async () => (client = await ensure()));
  const unhandled: unknown[] = [];
  const record = (reason: unknown) => { unhandled.push(reason); };
  process.on('unhandledRejection', record);
  const refresh = () => request(server).post(auth + '/refresh').set('Cookie', cookie).timeout(3000);
  try {
    if (silenceFirst) {
      const rotated = await refresh().expect(200);
      cookie = rotated.headers['set-cookie'][0].split(';')[0];
      first!.pause();
    }
    await expect.poll(async () => (await refresh()).status, { timeout: 5000, interval: 200 }).toBe(200);
    expect(connections).toBe(Math.max(...mute) + 1);
    expect(unhandled).toEqual([]);
  } finally {
    process.off('unhandledRejection', record);
    server.close();
    if (client?.isOpen) await client.disconnect();
    sockets.forEach(socket => socket.destroy());
    proxy.close();
  }
});

test('no orphan sockets while Redis is silent', async () => {
  const target = new URL(redisUrl);
  // The race hits about one client in eight, so run many at once, each behind its own proxy.
  const clients = await Promise.all(Array.from({ length: 40 }, async () => {
    const open = new Set<Socket>();
    let connections = 0;
    const proxy = createServer(socket => {
      open.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => open.delete(socket));
      // Only the first connection reaches Redis; later handshakes are never answered.
      if (++connections > 1) return void socket.resume();
      const upstream = connect(Number(target.port), target.hostname);
      socket.on('close', () => upstream.destroy());
      socket.pipe(upstream).pipe(socket);
    }).listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const address = proxy.address();
    if (!address || typeof address === 'string') throw Error('No proxy port');
    const local = new URL(redisUrl);
    local.port = String(address.port);
    const ensure = createRedis(local.href, logger);
    return { proxy, open, ensure, redis: await ensure(), connections: () => connections };
  }));
  try {
    clients.forEach(({ open }) => [...open][0].resetAndDestroy());
    await Promise.all(clients.map(async ({ ensure, connections }) => {
      const until = Date.now() + 6000;
      while (connections() < 4 && Date.now() < until) {
        ensure().catch(() => {});
        // The pace of incoming requests, not a wait for anything.
        await new Promise(resolve => setTimeout(resolve, 5 + Math.random() * 39));
      }
    }));
    expect(Math.min(...clients.map(client => client.connections()))).toBeGreaterThanOrEqual(4);
    await expect.poll(() => Math.max(...clients.map(client => client.open.size)), { timeout: 3000 })
      .toBeLessThanOrEqual(1);
    // Whatever survives a disconnect belongs to nobody.
    await Promise.all(clients.map(({ redis }) => redis.isOpen ? redis.disconnect() : undefined));
    await expect.poll(() => clients.reduce((sum, client) => sum + client.open.size, 0), { timeout: 3000 })
      .toBe(0);
  } finally {
    await Promise.all(clients.map(({ redis }) => redis.isOpen ? redis.disconnect() : undefined));
    clients.forEach(({ open, proxy }) => { open.forEach(socket => socket.destroy()); proxy.close(); });
  }
}, 15_000);
