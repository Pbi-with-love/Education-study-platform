import { io } from 'socket.io-client';
import { getAccessToken } from './http';

const SOCKET_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

let socket;

export function getSocket() {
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

export function disconnectSocket() {
  if (socket?.connected) {
    socket.disconnect();
  }
}
