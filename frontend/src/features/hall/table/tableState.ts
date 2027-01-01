import type { AnchorId, RoomSeating } from '@nexus/contracts';

import { DRAWN_CHAIRS, seatIndex } from '../seatIndex';
import type { CameraPose, HallBox, HallPhase, HallSeatViews, Vec3 } from '../types';

export type HallTableSceneProps = {
  anchorId: AnchorId;
  title: string;
  seating: RoomSeating | null;
  selfId?: string;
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
    const index = seatIndex(seatId);
    const chair = index < DRAWN_CHAIRS ? chairs[index] : undefined;
    return connected && chair ? [[userId, { chair, look }] as const] : [];
  }));
}

export function tableCamera(
  [x, y]: Vec3,
  solids: readonly HallBox[],
  aspect: number,
  presets?: HallSeatViews,
  device: keyof HallSeatViews = 'desktop',
  seat = 0,
): CameraPose {
  const preset = presets?.[device][seat] ?? presets?.[device][0];
  if (preset) {
    const [eyeX, eyeY, eyeZ, fov] = preset;
    const bakedAspect = device === 'phone' ? 375 / 812 : 1440 / 900;
    const fittedFov = 2 * Math.atan(Math.tan(fov * Math.PI / 360) * bakedAspect / aspect) * 180 / Math.PI;
    return {
      pos: [eyeX, eyeZ, -eyeY],
      look: [x, 0.84, -y],
      fov: Math.max(fov, fittedFov),
    };
  }

  const aisle = x < 0 ? 1 : -1;
  const scale = Math.max(1, ...solids.map(([, , hx, hy]) => Math.max(hx / 1.25, hy)));
  // Keep the entire table in frame when the container becomes taller than it is wide.
  const widthFittedFov = 2 * Math.atan(Math.tan(21 * Math.PI / 180) / aspect) * 180 / Math.PI;
  return {
    pos: [x + aisle * 2.65 * scale, 2.85 * scale, -y + 2.9 * scale],
    look: [x, 0.57, -y],
    fov: Math.max(43, widthFittedFov),
  };
}
