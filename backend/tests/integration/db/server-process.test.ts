import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { expect, test, vi } from 'vitest';
import { databaseUrl, redisUrl } from '../../helpers/env.ts';

test('server listens and drains on SIGTERM', async () => {
  const host = '127.0.0.1';
  const probe = createServer().listen(0, host);
  await once(probe, 'listening');
  const address = probe.address();
  if (!address || typeof address === 'string') throw Error('missing port');
  probe.close();
  await once(probe, 'close');
  const child = spawn(process.execPath, ['src/server.ts'], {
    env: { ...process.env, HOST: host, PORT: String(address.port), DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl, JWT_ACCESS_SECRET: 'test', JWT_REFRESH_SECRET: 'test' },
  });
  const exit = once(child, 'exit');
  try {
    await vi.waitFor(async () => {
      const response = await fetch('http://' + host + ':' + address.port + '/health');
      expect(response.ok).toBe(true);
    }, 5000);
    child.kill('SIGTERM');
    await vi.waitFor(() => expect(child.exitCode).toBe(0), 5000);
    expect(await exit).toEqual([0, null]);
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
  }
});

test('server exits on SIGTERM after a register and a login', async () => {
  const host = '127.0.0.1';
  const probe = createServer().listen(0, host);
  await once(probe, 'listening');
  const address = probe.address();
  if (!address || typeof address === 'string') throw Error('missing port');
  probe.close();
  await once(probe, 'close');
  const child = spawn(process.execPath, ['src/server.ts'], {
    env: { ...process.env, HOST: host, PORT: String(address.port), DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl, JWT_ACCESS_SECRET: 'test', JWT_REFRESH_SECRET: 'test' },
  });
  const exit = once(child, 'exit');
  const base = 'http://' + host + ':' + address.port;
  const post = (path: string, body: object) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    await vi.waitFor(async () => { expect((await fetch(base + '/health')).ok).toBe(true); }, 5000);
    const username = 'u' + crypto.randomUUID().slice(0, 8);
    const credentials = { email: username + '@example.test', password: 'password' };
    expect((await post('/api/auth/register', { ...credentials, username, displayName: 'Ada' })).status).toBe(201);
    expect((await post('/api/auth/login', credentials)).status).toBe(200);
    child.kill('SIGTERM');
    await vi.waitFor(() => expect(child.exitCode).toBe(0), 5000);
    expect(await exit).toEqual([0, null]);
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
  }
});
