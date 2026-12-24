import { config } from './platform/config.ts';
import { startServer } from './main/start.ts';

const { ticker, stop } = await startServer(config);
console.log(`Backend listening on http://${config.host}:${config.port}`);
ticker.start();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
