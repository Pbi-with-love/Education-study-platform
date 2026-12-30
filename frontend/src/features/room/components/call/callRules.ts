import type {
  CallRole,
  CallTileParticipant,
  PhoneTileWindow,
  SharedScreenView,
} from './types';

export function canSeeWatchDetails(_role: CallRole): boolean {
  throw new Error('callRules.canSeeWatchDetails is not implemented');
}

export function canPublishMedia(_role: CallRole): boolean {
  throw new Error('callRules.canPublishMedia is not implemented');
}

export function canViewSharedScreen(
  _role: CallRole,
  _sharedScreen: SharedScreenView | null | undefined,
): boolean {
  throw new Error('callRules.canViewSharedScreen is not implemented');
}

export function getAvatarInitials(_name: string): string {
  throw new Error('callRules.getAvatarInitials is not implemented');
}

export function selectPhoneVisibleTiles(
  _participants: readonly CallTileParticipant[],
  _offset: number,
  _maxVisible = 2,
): PhoneTileWindow {
  throw new Error('callRules.selectPhoneVisibleTiles is not implemented');
}

export function formatCountLine(_onlineCount: number, _maxCapacity: number): string {
  throw new Error('callRules.formatCountLine is not implemented');
}

export function formatWatchCount(_watchCount: number): string {
  throw new Error('callRules.formatWatchCount is not implemented');
}

export function getJoinNotice(_role: CallRole, _previewLocked: boolean): string {
  throw new Error('callRules.getJoinNotice is not implemented');
}
