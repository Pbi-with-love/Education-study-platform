import type { EntryStatus, RoomEntry, RoomSeating, RoomSnapshot } from '@nexus/contracts';
import type { HttpError } from '../../../lib/http';

export function matchesEntry(status: EntryStatus, requestId: string, roomId: string, entry?: RoomEntry): boolean {
  return status.requestId === requestId && status.state !== 'released' && status.roomId === roomId
    && (!entry || (status.sessionId === entry.sessionId && status.seatId === entry.seatId));
}

export function isUncertainEntry(error: HttpError): boolean {
  return !error.status || error.status >= 500;
}

export function hasConnectedSeat(
  seating: RoomSeating | null | undefined,
  roomId: string,
  sessionId: string | null,
  userId: string,
  entry?: RoomEntry,
): boolean {
  return Boolean(seating && seating.roomId === roomId && seating.sessionId === sessionId
    && (!entry || (entry.sessionId === sessionId && seating.seatRevision >= entry.seatRevision))
    && seating.seats.some((seat) => seat.connected && seat.userId === userId && (!entry || seat.seatId === entry.seatId)));
}

export function matchesSnapshot(
  snapshot: RoomSnapshot,
  { roomId, lurk, requestId, userId, entry, modern }: {
    roomId: string; lurk: boolean; requestId?: string; userId?: string; entry?: RoomEntry; modern: boolean;
  },
): boolean {
  if (snapshot.roomId !== roomId || snapshot.isLurker !== lurk || snapshot.entryRequestId !== requestId) return false;
  if (lurk) return !snapshot.seating;
  if (!modern && snapshot.seating === undefined) return true;
  return Boolean(userId && hasConnectedSeat(snapshot.seating, roomId, snapshot.sessionId, userId, entry));
}
