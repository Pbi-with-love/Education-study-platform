import type { RoomSeating } from '@nexus/contracts';

/** The seated scene has chairs for s01 to s06; every other seat stays in 2D. */
const DRAWN_CHAIRS = 6;

export function hasDrawnSeat(seating: RoomSeating | null, userId: string): boolean {
  return Boolean(seating?.seats.some(
    (seat) => seat.connected && seat.userId === userId && Number(seat.seatId.slice(1)) <= DRAWN_CHAIRS,
  ));
}

export type StageFailure = 'context-lost' | 'error' | 'unsupported';

export const STAGE_FAILURE_TEXT: Record<StageFailure, string> = {
  'context-lost': 'The 3D view stopped, so this is the 2D view.',
  error: "Couldn't load the 3D view, so this is the 2D view.",
  unsupported: "3D isn't available on this device.",
};

export const STAGE_FRAME_CLASS = 'relative order-first h-full min-h-48 shrink-0 overflow-hidden bg-surface-2';
