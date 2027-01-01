import type * as React from 'react';

export type CallRole = 'host' | 'member' | 'watch';

export type CallConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'unavailable';

export type CallTimerKind = 'focus' | 'short_break' | 'long_break';

export interface CallRoomSummary {
  title: string;
  onlineCount: number;
  maxCapacity: number;
  topic?: string;
}

export interface CallTimerView {
  formattedTime: string;
  cycleLabel: string;
  phaseLabel?: string | null;
  kind: CallTimerKind;
  paused?: boolean;
  /** Optional 0..1 progress ratio for the slim timer track. */
  progress?: number | null;
}

export interface CallTileParticipant {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  isSelf?: boolean;
  isMicOn: boolean;
  isCameraOn: boolean;
  connected?: boolean;
  /** Optional presentational video surface supplied by the host or fixture. */
  videoNode?: React.ReactNode;
}

export interface SharedScreenView {
  presenterId: string;
  presenterName: string;
  label?: string;
  isLocal?: boolean;
  /** Optional presentational screen surface supplied by the host or fixture. */
  contentNode?: React.ReactNode;
}

export interface CallWatcherEntry {
  userId: string;
  displayName: string;
}

export interface CallWatchView {
  /** Viewer count kept strictly separate from seated participants and in-call count. */
  count: number;
  /** Host-only viewer identities. Must never render when role !== 'host'. */
  watchers?: readonly CallWatcherEntry[];
  /** Host-only preview lock state (true = preview locked, false = preview open). */
  previewLocked?: boolean;
  /** Host-only pending confirmation state while changing preview lock. */
  previewPending?: boolean;
}

export interface CallErrorView {
  message: string;
  retryable?: boolean;
  source?: 'call' | 'mic' | 'camera' | 'screen';
}

export interface CameraPreviewView {
  status: 'closed' | 'loading' | 'open';
  /** Optional presentational private preview surface supplied by the host or fixture. */
  previewNode?: React.ReactNode;
}

export interface ConfirmedMediaView {
  isMicOn: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  isScreenSharePending?: boolean;
  cameraSlotFull?: boolean;
  canShareScreen?: boolean;
}

export interface CallLifecycleView {
  status: CallConnectionStatus;
  inCallCount: number;
  audioPlaybackBlocked?: boolean;
  pendingDisconnect?: boolean;
  anotherTabActive?: boolean;
  unavailableReason?: string;
  error?: CallErrorView | null;
}

export interface CallDisabledControls {
  joinCall?: boolean;
  cancelJoin?: boolean;
  leaveCall?: boolean;
  playAudio?: boolean;
  mic?: boolean;
  camera?: boolean;
  shareCamera?: boolean;
  shareScreen?: boolean;
  stopScreenShare?: boolean;
  keepListening?: boolean;
  retry?: boolean;
  deepFocus?: boolean;
  plan?: boolean;
  chat?: boolean;
  more?: boolean;
  leaveRoom?: boolean;
  previewLock?: boolean;
}

export interface CallExtraMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  onSelect: () => void;
  onCloseAutoFocus?: () => void;
}

export interface CallViewCallbacks {
  onJoinCall?: () => void;
  onCancelJoin?: () => void;
  onLeaveCall?: () => void;
  onPlayAudio?: () => void;
  onToggleMic?: (nextEnabled: boolean) => void;
  onPreviewCamera?: () => void;
  onCancelCameraPreview?: () => void;
  onShareCamera?: () => void;
  onStopCamera?: () => void;
  onShareScreen?: () => void;
  onStopScreenShare?: () => void;
  onKeepListening?: () => void;
  onRetry?: () => void;
  onToggleDeepFocus?: (nextEnabled: boolean) => void;
  onOpenPlan?: (opener: HTMLButtonElement) => void;
  onOpenChat?: () => void;
  onLeaveRoom?: () => void;
  onTogglePreviewLock?: (nextLocked: boolean) => void;
  onFoldChange?: (folded: boolean) => void;
}

export interface PhoneTileWindow {
  visible: readonly CallTileParticipant[];
  overflowCount: number;
  hasOverflow: boolean;
  totalPages: number;
  safeOffset: number;
}

export interface RoomCallViewProps {
  unreadChat?: boolean;
  /** The 2D/3D switch of the study stage; absent when 3D is not possible. */
  stage?: {
    on: boolean;
    onToggle: () => void;
    toggleRef?: React.Ref<HTMLButtonElement>;
  };
  role: CallRole;
  room: CallRoomSummary;
  timer?: CallTimerView | null;
  call: CallLifecycleView;
  media: ConfirmedMediaView;
  participants: readonly CallTileParticipant[];
  watch: CallWatchView;
  sharedScreen?: SharedScreenView | null;
  cameraPreview?: CameraPreviewView;
  isDeepFocus?: boolean;
  isCallColumnFolded?: boolean;
  disabledControls?: CallDisabledControls;
  /** Preserved existing 2D study area content. */
  studyArea: React.ReactNode | ((phoneMedia?: React.ReactNode) => React.ReactNode);
  /** Optional non-publish room overflow menu entries. */
  extraMoreItems?: readonly CallExtraMenuItem[];
  callbacks: CallViewCallbacks;
  /** Explicit layout override for deterministic testing; 'auto' follows matchMedia(min-width: 1024px). */
  layout?: 'auto' | 'desktop' | 'phone';
  titleRef?: React.Ref<HTMLHeadingElement>;
  moreTriggerRef?: React.Ref<HTMLButtonElement>;
  deepFocusButtonRef?: React.Ref<HTMLButtonElement>;
}
