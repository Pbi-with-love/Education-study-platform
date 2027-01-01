import type { ReactNode } from 'react';
import type {
  AnchorId,
  AvatarAppearance,
  HallFriendsResponse,
  RoomState,
  SeatId,
} from '@nexus/contracts';
import type {
  HallActionState,
  HallPanel,
  HallPreviewState,
} from '../../hall-overlay';

export type Loaded = 'idle' | 'loading' | 'ready' | 'error' | 'missing';

export type HallTable = {
  roomId: string;
  title: string;
  topic: string | null;
  description: string | null;
  hostName: string;
  state: RoomState;
  online: number;
  capacity: number;
  anchorId: AnchorId | null;
  seats: { seatId: SeatId; name: string | null }[] | null;
  matches: boolean;
};

export type HallFriends = {
  status: Loaded;
  list: HallFriendsResponse['friends'];
};

export type HallPrefs = {
  status: Loaded;
  visibility: 'public' | 'private' | null;
  look: AvatarAppearance;
};

export type HallStageProps = {
  tables: HallTable[];
  friends: HallFriends;
  prefs: HallPrefs;
  preview: HallPreviewState;
  entry: HallActionState;
  roomsStatus: Loaded;
  online: boolean;
  paused: boolean;
  reducedMotion: boolean;
  selfName: string;
  tableSearch: string;
  onTableSearch(text: string): void;
  onClearFilters(): void;
  openRoomId: string | null;
  onOpenRoom(roomId: string | null): void;
  onOpenRoomPage(roomId: string): void;
  startRoomId: string | null;
  entryNote: string | null;
  panel: HallPanel | null;
  onPanel(panel: HallPanel | null): void;
  slots: Record<
    'quickStudy' | 'studyPlan' | 'filters' | 'trending' | 'pager' | 'notifications' | 'rejoin',
    ReactNode
  >;
  nav: { id: string; label: string }[];
  onNavigate(id: string): void;
  onListView(): void;
  onSit(roomId: string): void;
  onWatch(roomId: string): void;
  onOpenProfile(userId: string): void;
  onFriendsWanted(wanted: boolean): void;
  onVisibility(next: 'public' | 'private'): Promise<void>;
  onEditLook(): void;
  onRetry(): void;
  onReady(): void;
  onUnsupported(): void;
};
