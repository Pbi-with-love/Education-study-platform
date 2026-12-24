import type { RoomState } from '@nexus/contracts';

export const ROOM_STATE_LABELS: Record<RoomState, string> = {
  open: 'Open',
  focusing: 'Focusing',
  break: 'On a break',
};
