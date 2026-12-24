import { config } from './platform/config.ts';
import { startServer } from './main/start.ts';

const { ticker, logger, stop } = await startServer(config);
logger.info(`Backend listening on http://${config.host}:${config.port}`);
ticker.start();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
