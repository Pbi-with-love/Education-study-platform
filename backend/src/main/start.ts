import http from 'node:http';
import { once } from 'node:events';
import type { config as settings } from '../platform/config.ts';
import type { MediaProvider } from '../modules/media/index.ts';
import { createContainer } from './container.ts';

export async function startServer(config: typeof settings, stream?: import('../platform/logger.ts').DestinationStream,
  chance?: (max: number) => number, provider?: MediaProvider) {
  const { app, io, ticker, drain, closeStores, logger } = createContainer(config, stream, chance, provider);
  const server = http.createServer(app);
  io.attach(server);
  await ticker.run('attendance');
  server.listen(config.port, config.host);
  await once(server, 'listening');
  void ticker.run('media');
  async function shutdown() {
    await ticker.stop();
    await io.close();
    await drain();
    await closeStores();
  }
  let stopping: Promise<void> | undefined;
  return { ticker, logger, stop: () => stopping ??= shutdown() };
}
