import {
  avatarAppearanceSchema,
  type AnchorId,
  type AvatarAppearance,
  type HallStamp,
  type Room,
  type RoomPreviewResponse,
  type RoomState,
  type SeatId,
} from '@nexus/contracts';
import type { AvatarAppearance as EditorLook } from '../../hall-avatar';
import type { HallPreviewState, HallTablePhase } from '../../hall-overlay';
import type { HallTable } from './types';

export interface TableSeatingEntry {
  anchorId: AnchorId | null;
  seats: { seatId: SeatId; name: string | null }[] | null;
}

const MAX_SEATING_ROOMS = 24;

export function buildSeatingRoomIds(
  results: Room[],
  firstPage: Room[],
  openRoomId: string | null,
): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];

  const add = (id: string | null | undefined) => {
    if (!id) return;
    const key = id.toLowerCase();
    if (seen.has(key) || ids.length >= MAX_SEATING_ROOMS) return;
    seen.add(key);
    ids.push(id);
  };

  for (const room of results) add(room.id);
  add(openRoomId);
  for (const room of firstPage) add(room.id);

  return ids;
}

export function buildHallTables(
  results: Room[],
  firstPage: Room[],
  seatingByRoomId: ReadonlyMap<string, TableSeatingEntry> | null,
  missingSeating: boolean,
): HallTable[] {
  const seen = new Set<string>();
  const ordered: { room: Room; matches: boolean }[] = [];

  for (const room of results) {
    const key = room.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push({ room, matches: true });
  }
  for (const room of firstPage) {
    const key = room.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push({ room, matches: false });
  }

  return ordered.map(({ room, matches }) => {
    const entry = missingSeating ? undefined : seatingByRoomId?.get(room.id.toLowerCase());
    return {
      roomId: room.id,
      title: room.title,
      topic: room.topic,
      description: room.description,
      hostName: room.hostName,
      state: room.state,
      online: room.participantCount,
      capacity: room.maxCapacity,
      anchorId: missingSeating ? null : (entry?.anchorId ?? null),
      seats: missingSeating ? null : (entry?.seats ?? null),
      matches,
    };
  });
}

function mapRoomStateToPhase(state: RoomState): HallTablePhase {
  if (state === 'focusing') return 'focus';
  if (state === 'break') return 'break';
  return 'open';
}

function formatRemainingText(
  timer: NonNullable<RoomPreviewResponse['preview']>['timer'],
  serverTime: number,
): string | undefined {
  if (!timer) return undefined;
  const ms = timer.remainingMs ?? (timer.endsAt !== null ? Math.max(0, timer.endsAt - serverTime) : null);
  if (ms === null) return undefined;
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function mapRoomPreview(roomId: string, response: RoomPreviewResponse): HallPreviewState {
  if (response.preview === null) {
    return {
      status: 'unavailable',
      roomId: response.roomId || roomId,
      data: null,
      code: response.join.code ?? response.silent.code ?? 'PREVIEW_UNAVAILABLE',
      retryable: false,
    };
  }

  const p = response.preview;
  return {
    status: 'ready',
    roomId: response.roomId || roomId,
    data: {
      roomId: response.roomId || roomId,
      title: p.title,
      subject: p.topic ?? '',
      visibility: p.visibility === 'private' ? 'private' : 'public',
      hostName: p.hostName,
      onlineCount: p.participantCount,
      maxCapacity: p.maxCapacity,
      phase: mapRoomStateToPhase(p.state),
      remainingText: formatRemainingText(p.timer, p.serverTime),
      join: response.join,
      silent: response.silent,
      previewEnabled: p.previewEnabled ?? true,
      correlatedEntry: p.previewEnabled !== undefined,
      isGroup: p.roomType === 'group',
      viewerCount: 0,
      isHost: false,
    },
  };
}

export function mapPreviewError(roomId: string, err: unknown): HallPreviewState {
  const obj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
  const status = typeof obj.status === 'number' ? obj.status : undefined;
  const code = typeof obj.code === 'string' ? obj.code : 'PREVIEW_UNAVAILABLE';
  const errorMessage = err instanceof Error ? err.message : undefined;

  return {
    status: 'unavailable',
    roomId,
    data: null,
    code,
    retryable: status !== 403 && status !== 404,
    errorMessage,
  };
}

export function stampTtlMs(stamp: HallStamp): number {
  const diff = Date.parse(stamp.validUntil) - Date.parse(stamp.serverTime);
  if (!Number.isFinite(diff) || diff <= 0) return 0;
  return Math.min(30_000, diff);
}

export function isHttp404(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { status?: unknown }).status === 404
  );
}

export function toContractAppearance(look: EditorLook): AvatarAppearance {
  return avatarAppearanceSchema.parse({
    skin: look.skin,
    face: look.face,
    body: look.body ?? 'Regular',
    hair: look.hair,
    hairColor: look.hairColor ?? 'hair_black',
    ...(look.tips ? { tips: look.tips } : {}),
    top: look.top,
    topColor: look.topColor,
    bottom: look.bottom,
    bottomColor: look.bottomColor,
    acc: look.acc,
    shoes: look.shoes ?? 'shoe_green',
    packColor: look.packColor ?? 'pack',
    hatColor: look.hatColor ?? 'beanie',
    ...(look.set !== undefined ? { set: look.set, way: look.way, cut: look.cut } : {}),
  });
}
