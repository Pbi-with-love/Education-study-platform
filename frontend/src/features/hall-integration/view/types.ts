import type { ReactNode } from 'react';
import type { HallFriends, HallPrefs, HallTable, Loaded } from '../state/types';
import type {
  HallActionState,
  HallCurrentSession,
  HallEntryControls,
  HallPanel,
  HallPreviewState,
} from '../../hall-overlay';

export type { HallFriends, HallPrefs, HallTable, Loaded };

/** Resolves when the learner is seated, or at once where there is nothing to play. */
export type SitDown = (roomId: string, seatId: string | undefined) => Promise<void>;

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
  onSit(roomId: string): void;
  onWatch(roomId: string): void;
  onOpenProfile(userId: string): void;
  onFriendsWanted(wanted: boolean): void;
  onEditLook(): void;
  onRetry(): void;
  onReady(): void;
  /** Filled while the hall can animate a Sit down. */
  sitRef?: React.MutableRefObject<SitDown | null>;
  onUnsupported(): void;
};
