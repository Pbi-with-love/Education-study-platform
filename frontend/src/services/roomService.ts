import { http } from '../lib/http';
import type {
  CreateRoomPayload,
  CreateRoomResponse,
  EntryStatusResponse,
  JoinRoomResponse,
  KnowledgeFeedResponse,
  LastSessionResponse,
  LeaveRoomResponse,
  RoomLobbyResponse,
  RoomMessagesResponse,
  RoomPreviewResponse,
  RoomsQuery,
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

export function joinRoom(
  roomId: string,
  silent = false,
  inviteCode?: string,
  requestId?: string,
): Promise<JoinRoomResponse> {
  return http<JoinRoomResponse>(`/api/rooms/${encodeURIComponent(roomId)}/join`, {
    method: 'POST',
    body: JSON.stringify({ silent, inviteCode, requestId: silent ? undefined : requestId }),
    signal: requestId ? AbortSignal.timeout(8_000) : undefined,
  });
}

export function getRoomEntry(requestId: string, method: 'GET' | 'DELETE' = 'GET'): Promise<EntryStatusResponse> {
  return http<EntryStatusResponse>(`/api/library/entries/${encodeURIComponent(requestId)}`, {
    method,
    signal: AbortSignal.timeout(5_000),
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

export function getRooms(filters: Partial<RoomsQuery> = {}): Promise<RoomLobbyResponse> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.topic) params.set('topic', filters.topic);
  if (filters.level) params.set('level', filters.level);
  if (filters.state) params.set('state', filters.state);
  if (filters.page) params.set('page', String(filters.page));
  params.set('sort', filters.sort ?? 'for_you');
  const search = params.toString();
  return http<RoomLobbyResponse>(`/api/rooms${search ? `?${search}` : ''}`);
}

export function getRoomPreview(room: string, inviteCode?: string, signal?: AbortSignal): Promise<RoomPreviewResponse> {
  let decoded = room;
  try {
    decoded = decodeURIComponent(room);
  } catch {
    // Keep malformed slugs intact so the server can reject them.
  }
  const query = inviteCode ? `?inviteCode=${encodeURIComponent(inviteCode)}` : '';
  return http<RoomPreviewResponse>(
    `/api/rooms/${encodeURIComponent(decoded)}/preview${query}`,
    { signal },
  );
}

export function getMessages(
  roomId: string,
  before?: string,
  signal?: AbortSignal,
  inviteCode?: string,
): Promise<RoomMessagesResponse> {
  const params = new URLSearchParams();
  if (before) params.set('before', before);
  if (inviteCode) params.set('inviteCode', inviteCode);
  const search = params.toString();
  const query = search ? `?${search}` : '';
  return http<RoomMessagesResponse>(
    `/api/rooms/${encodeURIComponent(roomId)}/messages${query}`,
    { signal },
  );
}
