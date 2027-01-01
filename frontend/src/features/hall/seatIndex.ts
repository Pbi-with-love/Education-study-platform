export const DRAWN_CHAIRS = 10;

export function seatIndex(seatId: string): number {
  return Number(seatId.slice(1)) - 1;
}

export function overflowSeats(seats: readonly { seatId: string; connected?: boolean }[] | null | undefined): number {
  return seats?.filter((seat) => seat.connected !== false && seatIndex(seat.seatId) >= DRAWN_CHAIRS).length ?? 0;
}
