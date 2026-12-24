import './gemini-fetch.ts';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { afterAll } from 'vitest';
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
const { config } = await import('../../src/platform/config.ts');
const { startServer } = await import('../../src/main/start.ts');
let server = await startServer(config);
export const runJob = (name: string) => server.ticker.run(name);
export async function restart() {
  await server.stop();
  server = await startServer(config);
}
afterAll(() => server.stop());
