import http from 'node:http';
import { config } from './platform/config.ts';
import { createContainer } from './main/container.ts';
const { app, io } = createContainer(config);
const { host, port } = config;
const server = http.createServer(app);
io.attach(server);
server.listen(port, host, () => {
  console.log(`Backend listening on http://${host}:${port}`);
});
