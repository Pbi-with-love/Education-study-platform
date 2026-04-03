import dotenv from 'dotenv';
import http from 'node:http';
import app from './app.js';
import { createSocketServer } from './socket.js';

dotenv.config();

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4000);
const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:3000';
const server = http.createServer(app);

createSocketServer(server, corsOrigin);

server.listen(port, host, () => {
  console.log(`Backend listening on http://${host}:${port}`);
});
