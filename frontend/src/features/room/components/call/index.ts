import type * as React from 'react';
import type { RoomCallViewProps } from './types';

export type * from './types';
export {
  canPublishMedia,
  canSeeWatchDetails,
  canViewSharedScreen,
  formatCountLine,
  formatWatchCount,
  getAvatarInitials,
  getJoinNotice,
  selectPhoneVisibleTiles,
} from './callRules';

export const RoomCallView: React.FC<RoomCallViewProps> = () => null;
