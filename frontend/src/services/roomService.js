import { http } from '../lib/http';

export function getRoomLobby() {
  return http('/api/rooms');
}

export function createRoom(payload) {
  return http('/api/rooms', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function joinRoom(roomId) {
  return http(`/api/rooms/${roomId}/join`, {
    method: 'POST',
  });
}

export function leaveRoom(roomId, sessionId) {
  return http(`/api/rooms/${roomId}/leave`, {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  });
}

export function getLastSession() {
  return http('/api/users/last-session');
}
