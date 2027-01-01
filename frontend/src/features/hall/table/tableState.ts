import type { AnchorId, RoomSeating } from '@nexus/contracts';

import type { CameraPose, HallPhase, Vec2, Vec3 } from '../types';

export type HallTableSceneProps = {
  anchorId: AnchorId;
  title: string;
  seating: RoomSeating | null;
  reducedMotion: boolean;
  onPhaseChange(phase: HallPhase, errorMessage?: string): void;
};

export function acceptSeating(current: RoomSeating | null, incoming: RoomSeating | null): RoomSeating | null {
  if (
    current && incoming &&
    incoming.roomId === current.roomId && incoming.sessionId === current.sessionId &&
    incoming.seatRevision <= current.seatRevision
  ) return current;
  return incoming;
}

export function occupantsAtChairs(seating: RoomSeating | null, chairs: readonly Vec3[]) {
  return new Map(seating?.seats.flatMap(({ seatId, userId, connected, look }) => {
    const chair = chairs[Number(seatId.slice(1)) - 1];
    return connected && chair ? [[userId, { chair, look }] as const] : [];
  }));
}

export function tableCamera([x, y]: Vec2, aspect: number): CameraPose {
  const aisle = x < 0 ? 1 : -1;
  // Keep the entire table in frame when the container becomes taller than it is wide.
  const widthFittedFov = 2 * Math.atan(Math.tan(21 * Math.PI / 180) / aspect) * 180 / Math.PI;
  return {
    pos: [x + aisle * 2.65, 2.85, -y + 2.9],
    look: [x, 0.57, -y],
    fov: Math.max(43, widthFittedFov),
  };
}
