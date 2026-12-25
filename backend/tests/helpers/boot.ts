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
  JWT_ACCESS_SECRET: 'test-access',
  JWT_REFRESH_SECRET: 'test-refresh',
  NODE_ENV: 'test',
});
export const url = 'http://' + host + ':' + addr.port;
const { config } = await import('../../src/platform/config.ts');
const { startServer } = await import('../../src/main/start.ts');
type Line = Record<string, unknown> & { msg?: string; level: number; err?: { code?: string } };
const lines: Line[] = [];
export const stream = { write(line: string) { lines.push(JSON.parse(line)); } };
export const logs = () => lines.slice();
export function errors() {
  const offset = lines.length;
  return () => lines.slice(offset).filter(line => line.level >= 50);
}
let chance: (max: number) => number = () => 1; // never finds
export function setRandomInt(next: typeof chance) { chance = next; }
const start = () => startServer(config, stream, (max) => chance(max));
let server = await start();
export const runJob = (name: string) => server.ticker.run(name);
export async function restart() {
  await server.stop();
  server = await start();
}
afterAll(() => server.stop());
