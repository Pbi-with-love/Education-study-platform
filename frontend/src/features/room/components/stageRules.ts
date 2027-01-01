import type { RoomSeating } from '@nexus/contracts';

/** The seated scene has chairs for s01 to s06; every other seat stays in 2D. */
const DRAWN_CHAIRS = 6;

export function hasDrawnSeat(seating: RoomSeating | null, userId: string): boolean {
  return Boolean(seating?.seats.some(
    (seat) => seat.connected && seat.userId === userId && Number(seat.seatId.slice(1)) <= DRAWN_CHAIRS,
  ));
}
