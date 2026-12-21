import { io } from 'socket.io-client';
import type { TypedSocket } from '../types/socket';
import { getAccessToken } from './http';

const SOCKET_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

let socket: TypedSocket | undefined;

export function getSocket(): TypedSocket {
  const token = getAccessToken();

  if (!token) {
    throw new Error('Access token is required for realtime features.');
  }

  if (!socket) {
    socket = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['websocket'],
    });
  }

  socket.auth = { token };

  if (!socket.connected) {
    socket.connect();
  }

  return socket;
}

export function disconnectSocket(): void {
  if (socket?.connected) {
    socket.disconnect();
  }
}
