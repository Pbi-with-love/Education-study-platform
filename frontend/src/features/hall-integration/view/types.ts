import type { ReactNode } from 'react';
import type { HallFriends, HallPrefs, HallTable, Loaded } from '../state/types';
import type {
  HallActionState,
  HallCurrentSession,
  HallEntryControls,
  HallPanel,
  HallPreviewState,
  HallVisibility,
} from '../../hall-overlay';

export type { HallFriends, HallPrefs, HallTable, Loaded };

export type HallStageProps = {
  tables: HallTable[];
  listOnly?: boolean;
  friends: HallFriends;
  prefs: HallPrefs;
  preview: HallPreviewState;
  entry: HallActionState;
  entryControls?: HallEntryControls;
  currentSession?: HallCurrentSession | null;
  onLeaveCurrentTable?: () => void;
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
  /** Absent: the Preview offers no room page. */
  onOpenRoomPage?: (roomId: string) => void;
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
  onSit(roomId: string, disclosed?: HallVisibility): void;
  onWatch(roomId: string): void;
  onOpenProfile(userId: string): void;
  onFriendsWanted(wanted: boolean): void;
  onVisibility(next: 'public' | 'private'): Promise<void>;
  onEditLook(): void;
  onRetry(): void;
  onReady(): void;
  onUnsupported(): void;
};
