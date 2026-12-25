import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@nexus/contracts';
import { getAccessToken } from './http';

export type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const SOCKET_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

let socket: TypedSocket | undefined;

export function createSocket(): TypedSocket {
  return io(SOCKET_URL, {
    autoConnect: false,
    transports: ['websocket'],
    reconnection: false,
    timeout: 5000,
  });
}

export function getSocket(options?: { connect?: boolean }): TypedSocket {
  const shouldConnect = options?.connect ?? true;
  const token = getAccessToken();

  if (!token) {
    throw new Error('Access token is required for realtime features.');
  }

  if (!socket) {
    socket = createSocket();
  }

  socket.auth = { token };

  if (shouldConnect && !socket.connected) {
    socket.connect();
  }

  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
  }
}
