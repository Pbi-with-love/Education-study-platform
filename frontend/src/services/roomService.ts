import { http } from '../lib/http';
import type {
  CreateRoomPayload,
  CreateRoomResponse,
  JoinRoomResponse,
  KnowledgeFeedResponse,
  LastSessionResponse,
  LeaveRoomResponse,
  RoomLobbyResponse,
} from '@nexus/contracts';

export function getRoomLobby(): Promise<RoomLobbyResponse> {
  return http<RoomLobbyResponse>('/api/rooms');
}

export function createRoom(payload: CreateRoomPayload): Promise<CreateRoomResponse> {
  return http<CreateRoomResponse>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function joinRoom(roomId: string): Promise<JoinRoomResponse> {
  return http<JoinRoomResponse>(`/api/rooms/${encodeURIComponent(roomId)}/join`, {
    method: 'POST',
  });
}

export function leaveRoom(roomId: string, sessionId: string): Promise<LeaveRoomResponse> {
  return http<LeaveRoomResponse>(`/api/rooms/${encodeURIComponent(roomId)}/leave`, {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  });
}

export function getLastSession(): Promise<LastSessionResponse> {
  return http<LastSessionResponse>('/api/users/last-session');
}

export function getKnowledgeFeed(): Promise<KnowledgeFeedResponse> {
  return http<KnowledgeFeedResponse>('/api/rooms/knowledge-feed');
}
