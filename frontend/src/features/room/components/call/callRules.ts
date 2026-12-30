import type {
  CallRole,
  CallTileParticipant,
  PhoneTileWindow,
  SharedScreenView,
} from './types';

export function canSeeWatchDetails(role: CallRole): boolean {
  return role === 'host';
}

export function canPublishMedia(role: CallRole): boolean {
  return role !== 'watch';
}

export function canViewSharedScreen(
  role: CallRole,
  sharedScreen: SharedScreenView | null | undefined,
): boolean {
  return role !== 'watch' && Boolean(sharedScreen);
}

export function getAvatarInitials(name: string): string {
  const tokens = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  if (tokens.length === 0) return '';
  return tokens
    .map((token) => Array.from(token)[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}

export function selectPhoneVisibleTiles(
  participants: readonly CallTileParticipant[],
  offset: number,
  maxVisible = 2,
): PhoneTileWindow {
  if (participants.length === 0 || maxVisible <= 0) {
    return {
      visible: [],
      overflowCount: 0,
      hasOverflow: false,
      totalPages: 0,
      safeOffset: 0,
    };
  }

  const totalPages = Math.ceil(participants.length / maxVisible);
  const maxStart = Math.max(0, (totalPages - 1) * maxVisible);
  const normalizedOffset = Number.isFinite(offset) ? Math.floor(offset) : 0;
  const safeOffset = Math.min(Math.max(0, normalizedOffset), maxStart);
  const visible = participants.slice(safeOffset, safeOffset + maxVisible);
  const overflowCount = Math.max(0, participants.length - visible.length);

  return {
    visible,
    overflowCount,
    hasOverflow: overflowCount > 0,
    totalPages,
    safeOffset,
  };
}

export function formatCountLine(onlineCount: number, maxCapacity: number): string {
  return `${onlineCount} online · up to ${maxCapacity}`;
}

export function formatWatchCount(watchCount: number): string {
  return `${watchCount} watching`;
}

export function getJoinNotice(role: CallRole, previewLocked: boolean): string {
  if (role === 'watch') {
    return 'Receive-only. You can hear audio and see cameras only.';
  }
  if (canSeeWatchDetails(role) && previewLocked) {
    return 'Preview is locked. Your mic and camera stay off until you turn them on.';
  }
  return 'Viewers can hear you and see your camera when preview is enabled. Your mic and camera stay off.';
}
