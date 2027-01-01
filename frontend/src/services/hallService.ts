import {
  hallAppearanceUpdateSchema,
  hallFriendsResponseSchema,
  hallPreferencesSchema,
  hallSeatingResponseSchema,
  hallVisibilityUpdateSchema,
  type HallAppearanceUpdate,
  type HallFriendsResponse,
  type HallPreferences,
  type HallSeatingResponse,
  type HallVisibilityUpdate,
  type Room,
} from '@nexus/contracts';
import { http } from '../lib/http';

const MAX_SEATING_ROOMS = 24;

export async function getHallSeating(
  roomIds: string[],
  signal?: AbortSignal,
): Promise<HallSeatingResponse> {
  const seen = new Set<string>();
  const params = new URLSearchParams();
  for (const id of roomIds) {
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    params.append('roomId', id);
    if (seen.size >= MAX_SEATING_ROOMS) break;
  }
  const raw = await http<unknown>(`/api/rooms/hall-seating?${params.toString()}`, { signal });
  return hallSeatingResponseSchema.parse(raw);
}

export async function getHallFriends(signal?: AbortSignal): Promise<HallFriendsResponse> {
  const raw = await http<unknown>('/api/social/friends', { signal });
  return hallFriendsResponseSchema.parse(raw);
}

export async function getHallPreferences(signal?: AbortSignal): Promise<HallPreferences> {
  const raw = await http<unknown>('/api/users/hall-preferences', { signal });
  return hallPreferencesSchema.parse(raw);
}

export async function updateHallVisibility(
  payload: HallVisibilityUpdate,
): Promise<HallPreferences> {
  const body = hallVisibilityUpdateSchema.parse(payload);
  const raw = await http<unknown>('/api/users/hall-visibility', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return hallPreferencesSchema.parse(raw);
}

export async function updateHallAppearance(
  payload: HallAppearanceUpdate,
): Promise<HallPreferences> {
  const body = hallAppearanceUpdateSchema.parse(payload);
  const raw = await http<unknown>('/api/users/hall-appearance', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return hallPreferencesSchema.parse(raw);
}

/** The rooms that have a table (contract of spec 092; no shared schema yet). */
export async function getHallRooms(signal?: AbortSignal): Promise<Room[]> {
  const raw = await http<{ rooms?: Room[] }>('/api/rooms/hall-rooms', { signal });
  if (!Array.isArray(raw.rooms)) throw new Error('Unexpected hall rooms answer.');
  return raw.rooms;
}
