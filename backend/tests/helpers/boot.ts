import './gemini-fetch.ts';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { databaseUrl, redisUrl } from './env.ts';
const host = '127.0.0.1';
const probe = createServer().listen(0, host);
await once(probe, 'listening');
const addr = probe.address();
if (!addr || typeof addr === 'string') throw Error('No port');
probe.close();
await once(probe, 'close');
Object.assign(process.env, {
  HOST: host,
  PORT: String(addr.port),
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  GEMINI_API_KEY: 'test-key',
  JWT_ACCESS_SECRET: 'test-access',
  JWT_REFRESH_SECRET: 'test-refresh',
  NODE_ENV: 'test',
});
export const url = 'http://' + host + ':' + addr.port;
const entry = '../../src/server';
await import(entry);
for (let i = 0; i < 100; i++) {
  if (
    await fetch(url + '/health').then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (i === 99) throw Error('Server unavailable');
  await delay(20);
}
