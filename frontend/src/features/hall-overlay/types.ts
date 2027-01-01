import type * as React from 'react';

export type HallView = 'hall' | 'list';
export type HallLayout = 'desktop' | 'phone';
export type HallPanel = 'preview' | 'friends' | 'nav' | 'avatar' | 'view' | 'plan';
export type HallTablePhase = 'focus' | 'break' | 'open' | 'not_started';
export type HallVisibility = 'public' | 'private';
export type HallSearchScope = 'tables' | 'friends';

export type HallErrorCode =
  | 'ROOM_FULL'
  | 'ROOM_CLOSED'
  | 'BANNED'
  | 'INVITE_REQUIRED'
  | 'INVITE_INVALID'
  | 'FORBIDDEN'
  | 'PREVIEW_DISABLED'
  | 'LAST_SEAT_TAKEN'
  | 'PREVIEW_UNAVAILABLE';

export interface HallTableAnchor {
  xPct: number;
  yPct: number;
}

export interface HallTableItem {
  roomId: string;
  title: string;
  subject: string;
  description?: string;
  onlineCount: number;
  maxCapacity: number;
  phase: HallTablePhase;
  remainingText?: string;
  hostName: string;
  visibility: HallVisibility;
  anchor?: HallTableAnchor;
  seats?: readonly { seatId: string; name: string | null }[] | null;
  /** Set when the server already filtered: false hides the table from search. */
  matches?: boolean;
}

export interface HallFriendTableRef {
  roomId: string;
  title: string;
  visibility: HallVisibility;
  isActive: boolean;
}

export interface HallFriendItem {
  userId: string;
  displayName: string;
  canDiscoverTable: boolean;
  table?: HallFriendTableRef | null;
}

export interface HallFilteredFriend {
  friend: HallFriendItem;
  permittedTable: HallFriendTableRef | null;
}

export interface HallPermission {
  allowed: boolean;
  code: HallErrorCode | string | null;
}

export interface HallTablePreview {
  roomId: string;
  title: string;
  subject: string;
  visibility: HallVisibility;
  hostName: string;
  onlineCount: number;
  maxCapacity: number;
  phase: HallTablePhase;
  remainingText?: string;
  join: HallPermission;
  silent: HallPermission;
  previewEnabled: boolean;
  correlatedEntry?: boolean;
  isGroup?: boolean;
  viewerCount: number;
  viewerNames?: readonly string[];
  isHost: boolean;
}

export type HallPreviewState =
  | { status: 'idle'; roomId?: string | null; data?: null }
  | { status: 'loading'; roomId: string; data?: null }
  | {
      status: 'unavailable';
      roomId: string;
      data: null;
      code?: HallErrorCode | string;
      retryable?: boolean;
      errorMessage?: string;
    }
  | { status: 'ready'; roomId: string; data: HallTablePreview };

export type HallActionState =
  | { status: 'idle' }
  | { status: 'pending'; intent: 'sit' | 'watch' | 'leave'; roomId: string }
  | { status: 'last_seat_lost'; roomId: string }
  | { status: 'error'; roomId?: string; code?: HallErrorCode | string; message?: string };

export interface HallCurrentSession {
  roomId: string;
  roomTitle: string;
  role: 'seated' | 'watching';
}

export type HallDiscoveryState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'error'; errorMessage?: string };

export interface HallAsyncState<T> {
  data: T;
  pending: boolean;
  errorMessage: string | null;
  latestRequestId: number;
}

export interface HallPreviewBanner {
  tone: 'info' | 'warning' | 'danger';
  message: string;
  offerOtherTables: boolean;
  offerLeave: boolean;
}

export interface HallPreviewModel {
  status: 'idle' | 'loading' | 'unavailable' | 'ready';
  roomId: string | null;
  data: HallTablePreview | null;
  canSit: boolean;
  canWatch: boolean;
  showWatchOption: boolean;
  isPending: boolean;
  isRoomFull: boolean;
  requiresLeave: boolean;
  viewerCount: number;
  visibleViewerNames: string[];
  banner: HallPreviewBanner | null;
}

export interface HallStudyPlanItem {
  id: string;
  text: string;
  done: boolean;
}

export interface HallEntryControls {
  visibility: HallVisibility | null;
  choice: HallVisibility | null;
  onChoice: (choice: HallVisibility) => void;
  onCancel: () => void;
  savingFailed: boolean;
}

export interface HallOverlayProps {
  view: HallView;
  canSwitchToHall?: boolean;
  layout?: HallLayout;
  sceneSlot: React.ReactNode;
  movementSlot?: React.ReactNode;
  selectedRoomId: string | null;
  selectedFriendId?: string | null;
  tables: readonly HallTableItem[];
  friends: readonly HallFriendItem[];
  preview: HallPreviewState;
  actionState: HallActionState;
  entryControls?: HallEntryControls;
  currentSession?: HallCurrentSession | null;
  tableDiscovery?: HallDiscoveryState;
  friendDiscovery?: HallDiscoveryState;
  tableQuery?: string;
  subjectFilter?: string;
  friendQuery?: string;
  activePanel?: HallPanel | null;
  initialPanel?: HallPanel | null;
  myTableVisibility: HallVisibility | null; // null: not chosen yet
  myTableVisibilityPending?: boolean;
  myTableVisibilityError?: string | null;
  onRetryMyTableVisibility?: () => void;
  selfLabel: string;
  reducedMotion?: boolean;
  hasWalked?: boolean;
  studyPlanItems?: readonly HallStudyPlanItem[];
  onToggleStudyPlanItem?: (id: string) => void;
  onAddStudyPlanItem?: (text: string) => void;
  onSelect: (roomId: string | null) => void;
  onPreview: (roomId: string) => void;
  /** `disclosed` is the visibility choice that was on screen at the click. */
  onSit: (roomId: string, disclosed?: HallVisibility) => void;
  onWatch: (roomId: string) => void;
  onEditAvatar: () => void;
  onViewChange: (view: HallView) => void;
  onPanelChange: (open: boolean) => void;
  onActivePanelChange?: (panel: HallPanel | null) => void;
  onQuickStudy: () => void;
  onRecenter: () => void;
  onTurnCamera: (direction: 'left' | 'right') => void;
  onNavigate: (destination: 'dashboard' | 'rooms' | 'profile') => void;
  onOpenFriendProfile: (userId: string) => void;
  onFindStudyBuddies: () => void;
  onOtherTables: () => void;
  onRetryTables: () => void;
  onRetryFriends: () => void;
  onRetryPreview: (roomId?: string) => void;
  onLeaveCurrentTable: (roomId: string) => void;
  onMyTableVisibilityChange: (visibility: HallVisibility) => void;
  onReducedMotionChange: (reduced: boolean) => void;
  onTableQueryChange?: (query: string) => void;
  onSubjectFilterChange?: (subject: string) => void;
  onFriendQueryChange?: (query: string) => void;
  quickStudySlot?: React.ReactNode;
  studyPlanSlot?: React.ReactNode;
  filtersSlot?: React.ReactNode;
  trendingSlot?: React.ReactNode;
  pagerSlot?: React.ReactNode;
  notificationsSlot?: React.ReactNode;
  rejoinSlot?: React.ReactNode;
  navItems?: readonly { id: string; label: string }[];
  onNavigateItem?: (id: string) => void;
  tagRef?: React.Ref<HTMLDivElement>;
  keyboard?: 'window' | 'stage';
  sharedWalking?: boolean;
  selectedTableSeats?: readonly { seatId: string; name: string | null }[] | null;
  chipTables?: readonly HallTableItem[];
  setChipRef?: (roomId: string, el: HTMLButtonElement | null) => void;
  online?: boolean;
  roomsStatus?: 'idle' | 'loading' | 'ready' | 'error' | 'missing';
  friendsStatus?: 'idle' | 'loading' | 'ready' | 'error' | 'missing';
  prefsStatus?: 'idle' | 'loading' | 'ready' | 'error' | 'missing';
  entryNote?: string | null;
  onClearFilters?: () => void;
  onCreateRoom?: () => void;
  onOpenRoomPage?: (roomId: string) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  searchDropdownOpen?: boolean;
  onSearchDropdownOpenChange?: (open: boolean) => void;
  onSearchScopeChange?: (scope: HallSearchScope) => void;
  hasFilters?: boolean;
  sceneStatusOverlay?: React.ReactNode;
  stageRef?: React.Ref<HTMLDivElement>;
}
