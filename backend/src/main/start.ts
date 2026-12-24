import http from 'node:http';
import { once } from 'node:events';
import type { config as settings } from '../platform/config.ts';
import { createContainer } from './container.ts';

export async function startServer(config: typeof settings) {
  const { app, io, ticker, drain, closeStores } = createContainer(config);
  const server = http.createServer(app);
  io.attach(server);
  server.listen(config.port, config.host);
  await once(server, 'listening');
  async function shutdown() {
    await ticker.stop();
    await io.close();
    await drain();
    await closeStores();
  }
  let stopping: Promise<void> | undefined;
  return { ticker, stop: () => stopping ??= shutdown() };
}
