import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { flushSync } from 'react-dom';
import {
  MonitorSmartphone,
  Moon,
  Pause,
  Play,
  StopCircle,
  Timer,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AuthUser,
  Goal,
  GoalInput,
  ParticipantStatus,
  PomodoroCycleType,
  PomodoroState,
  Question,
  ReactionType,
  Room,
  RoomPhase,
} from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card, CardTitle } from '../../../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '../../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs';
import { StudyPlanEntry } from '../../study-plan';
import {
  BREAK_OPEN_TEXT,
  PHASES,
  PHASE_COLORS,
  PHASE_DESCRIPTIONS,
  PHASE_NAMES,
  POMODORO_PRESETS,
} from '../constants';
import { useRoomAccess } from '../hooks/useRoomAccess';
import { ROOM_MESSAGES } from '../state/messages';
import {
  canDelete,
  memberActions,
  type ContentAction,
  type MemberAction,
  type Role,
} from '../state/moderation';
import { buildGroupStatusSummary } from '../state/presence';
import { openCount } from '../state/questions';
import { isBreakLive, timerName } from '../state/rhythm';
import { useLoggedVisit, useRoom, type CommandResult } from '../state/RoomProvider';
import type { ConnectionState, OutboxMessage, RoomMessage } from '../state/roomReducer';
import type { MobileTab, RoomParticipant, StudyPresence } from '../types';
import { ChatPanel } from './ChatPanel';
import { advanceChatReadMarker, isNewChatMessage } from './chatReadMarker';
import { MobileNav } from './MobileNav';
import { ParticipantsSidebar } from './ParticipantsSidebar';
import { RoomDialogs, type RoomDialogState } from './RoomDialogs';
import { hasDrawnSeat, STAGE_FAILURE_TEXT, STAGE_FRAME_CLASS, type StageFailure } from './stageRules';
import { useTableAnchor } from './useTableAnchor';
import {
  RoomCallView,
  type CallErrorView,
  type CallExtraMenuItem,
  type CallLifecycleView,
  type CallTileParticipant,
  type CallTimerView,
  type CallWatchView,
  type CameraPreviewView,
  type SharedScreenView,
} from './call';
import { FocusSwitch } from './focus/FocusSwitch';
import { PeopleToggle } from './focus/PeopleToggle';
import { SideRail } from './focus/SideRail';
import { GoalStrip } from './goals/GoalStrip';
import { QuestionsPanel } from './questions/QuestionsPanel';

interface ActiveRoomViewProps {
  currentUser: AuthUser;
  room: Room;
  sessionId: string | null;
  connection: ConnectionState;
  isHost: boolean;
  canControl: boolean;
  isLurking: boolean;
  isAdminVisit?: boolean;
  activeTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab) => void;
  isActive: boolean;
  roomPhase: RoomPhase | null;
  pomodoroState: PomodoroState | null;
  formattedPomodoroTime: string;
  showPomodoroMenu: boolean;
  onPomodoroMenuOpenChange: (open: boolean) => void;
  onStartPomodoro: (cycleType: PomodoroCycleType, durationMinutes: number) => void;
  onTogglePomodoro: () => void;
  onCancelPomodoro: () => void;
  onSetPhase: (phase: RoomPhase) => void;
  participants: RoomParticipant[];
  visibleCount: number;
  connectedCount: number;
  myStatus: ParticipantStatus;
  myPresence?: StudyPresence;
  isUpdatingPresence?: boolean;
  presenceError?: string;
  onClearPresenceError?: () => void;
  onSetStatus: (status: ParticipantStatus) => void;
  onUpdatePresence?: (next: StudyPresence) => Promise<CommandResult>;
  isMicOn: boolean;
  isCameraOn: boolean;
  hasLocalStream: boolean;
  bindLocalVideo: (el: HTMLVideoElement | null) => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  isClosingRoom: boolean;
  onCloseRoom: () => void;
  onLeaveRoom: () => void;
  goalsByUserId: Record<string, Goal[]>;
  seenNames: Record<string, string>;
  onSetGoals: (goals: GoalInput[]) => Promise<CommandResult>;
  onToggleGoal: (goalId: string, done: boolean) => Promise<void>;
  questions: Question[];
  askedIds: string[];
  votedIds: string[];
  onAskQuestion: (body: string, isAnonymous: boolean) => Promise<CommandResult>;
  onVoteQuestion: (questionId: string, vote: boolean) => Promise<void>;
  onAcceptAnswer: (questionId: string, messageId: string) => Promise<void>;
  onSendAnswer: (questionId: string, body: string) => boolean;
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  chatLocked: boolean;
  chatContext: string;
  chatInput: string;
  onChatContextChange: (emoji: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (event: FormEvent) => void;
  onReaction: (messageId: string, reaction: ReactionType) => void;
  onRetryMessage: (localId: string) => void;
  onDeleteMessage: (localId: string) => void;
  autoOpenInvite?: boolean;
  onConsumeAutoOpenInvite?: () => void;
  stageView?: '2d' | '3d';
  onStageViewChange?: (next: '2d' | '3d') => void;
}

const MediaTrackVideo: React.FC<{
  track: MediaStreamTrack;
  muted?: boolean;
  className?: string;
  label: string;
}> = ({ track, muted = false, className = 'h-full w-full object-cover', label }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (typeof MediaStream !== 'undefined') {
      el.srcObject = new MediaStream([track]);
    }
    return () => {
      el.srcObject = null;
    };
  }, [track]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={muted}
      aria-label={label}
      className={className}
    />
  );
};

const RemoteAudioTrack: React.FC<{
  track: MediaStreamTrack;
  playbackCallbacks: Set<() => void>;
  onPlaybackBlocked: (trackId: string, blocked: boolean) => void;
}> = ({ track, playbackCallbacks, onPlaybackBlocked }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || typeof MediaStream === 'undefined') return;
    el.srcObject = new MediaStream([track]);
    let attempt = 0;
    const play = async () => {
      const currentAttempt = ++attempt;
      let blocked = false;
      try {
        await el.play();
      } catch {
        blocked = true;
      }
      if (currentAttempt === attempt) onPlaybackBlocked(track.id, blocked);
    };

    playbackCallbacks.add(play);
    void play();
    return () => {
      attempt += 1;
      playbackCallbacks.delete(play);
      el.srcObject = null;
      onPlaybackBlocked(track.id, false);
    };
  }, [track, playbackCallbacks, onPlaybackBlocked]);

  return <audio ref={audioRef} className="hidden" />;
};

const PHASE_PRESS_COLORS: Record<RoomPhase, string> = {
  PROBLEM: 'hover:bg-warning-tint-hover active:bg-warning-tint-active',
  DISCUSSION: 'hover:bg-info-tint-hover active:bg-info-tint-active',
  SOLUTION: 'hover:bg-success-tint-hover active:bg-success-tint-active',
  SUMMARY: 'hover:bg-info-tint-hover active:bg-info-tint-active',
};

const stageLoading = (
  <div role="img" aria-label="Your table in 3D" data-phase="loading" className={STAGE_FRAME_CLASS}>
    <p className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">
      Setting the table…
    </p>
  </div>
);

const DESKTOP = '(min-width: 1024px)';

function subscribeDesktop(onChange: () => void): () => void {
  const query = window.matchMedia?.(DESKTOP);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

const matchesDesktop = () => window.matchMedia?.(DESKTOP).matches ?? true;

function mapCallError(errorCode: string | null | undefined): CallErrorView | null {
  if (!errorCode || errorCode === 'MEDIA_IN_USE') return null;
  switch (errorCode) {
    case 'MEDIA_UNAVAILABLE':
      return { message: 'Video service is temporarily unavailable.', retryable: true };
    case 'denied':
      return { message: 'Permission denied to join the call.', retryable: true };
    case 'busy':
      return { message: 'Media service is busy. Please try again.', retryable: true };
    case 'timed_out':
      return { message: 'Connection timed out. Please try again.', retryable: true };
    default:
      return { message: 'Unable to connect to the call.', retryable: true };
  }
}

type DeviceSourceKey = 'microphone' | 'camera' | 'screen_share';
type DeviceErrorCode = 'denied' | 'busy' | 'unavailable';

const DEVICE_ERROR_CONFIG: Record<
  DeviceSourceKey,
  {
    source: 'mic' | 'camera' | 'screen';
    messages: Record<DeviceErrorCode, string>;
  }
> = {
  microphone: {
    source: 'mic',
    messages: {
      denied: 'Microphone permission denied. Allow microphone access in your browser and try again.',
      busy: 'Microphone is busy in another app. Close it and try again.',
      unavailable: 'No microphone was found on this device.',
    },
  },
  camera: {
    source: 'camera',
    messages: {
      denied: 'Camera permission denied. Allow camera access in your browser and try again.',
      busy: 'Camera is busy in another app. Close it and try again.',
      unavailable: 'No camera was found on this device.',
    },
  },
  screen_share: {
    source: 'screen',
    messages: {
      denied: 'Screen sharing permission denied. Allow screen sharing in your browser and try again.',
      busy: 'Screen sharing is currently busy. Please try again.',
      unavailable: 'Screen sharing is unavailable on this browser.',
    },
  },
};

function mapDeviceError(
  sources: Record<DeviceSourceKey, { errorCode: string | null }> | undefined,
  sourceOrder: readonly DeviceSourceKey[] = ['microphone', 'camera', 'screen_share'],
): CallErrorView | null {
  if (!sources) return null;
  for (const key of sourceOrder) {
    const errorCode = sources[key].errorCode;
    if (errorCode === 'denied' || errorCode === 'busy' || errorCode === 'unavailable') {
      const { source, messages } = DEVICE_ERROR_CONFIG[key];
      return { message: messages[errorCode], retryable: false, source };
    }
  }
  return null;
}

export const ActiveRoomView: React.FC<ActiveRoomViewProps> = ({
  currentUser,
  room,
  sessionId,
  connection,
  isHost,
  canControl,
  isLurking,
  isAdminVisit: isAdminVisitProp,
  activeTab,
  onSelectMobileTab,
  isActive,
  roomPhase,
  pomodoroState,
  formattedPomodoroTime,
  showPomodoroMenu,
  onPomodoroMenuOpenChange,
  onStartPomodoro,
  onTogglePomodoro,
  onCancelPomodoro,
  onSetPhase,
  participants,
  visibleCount,
  connectedCount,
  myStatus,
  myPresence,
  isUpdatingPresence,
  presenceError,
  onClearPresenceError,
  onSetStatus,
  onUpdatePresence,
  isClosingRoom,
  onCloseRoom,
  onLeaveRoom,
  goalsByUserId,
  seenNames,
  onSetGoals,
  onToggleGoal,
  questions,
  askedIds,
  votedIds,
  onAskQuestion,
  onVoteQuestion,
  onAcceptAnswer,
  onSendAnswer,
  messages,
  outbox,
  chatLocked,
  chatContext,
  chatInput,
  onChatContextChange,
  onChatInputChange,
  onSendMessage,
  onReaction,
  onRetryMessage,
  onDeleteMessage,
  autoOpenInvite = false,
  onConsumeAutoOpenInvite,
  stageView = '2d',
  onStageViewChange,
}) => {
  const {
    hasOlder,
    reachedStart,
    older,
    missedSince,
    lastOlderAddedCount,
    loadOlderMessages,
    statusLog,
    isOlderTab,
    focusEnabled,
    setFocusEnabled,
    focusFolded,
    focusHolding,
    openPanel,
    myRole,
    mentionCandidates,
    roomGroup,
    isAdminVisit: contextAdminVisit,
    deleteMessage,
    deleteQuestion,
    viewerCount,
    callState,
    previewEnabled,
    previewPending,
    watchers,
    isDeepFocus,
    joinCall,
    cancelJoinCall,
    leaveCall,
    playCallAudio,
    toggleCallMic,
    previewCamera,
    cancelCameraPreview,
    shareCamera,
    stopCamera,
    startScreenShare,
    stopScreenShare,
    dismissCameraSlotFull,
    setPreviewLocked,
    enterDeepFocus,
    exitDeepFocus,
    setVisibleRemoteUsers,
    seating,
  } = useRoom();

  const drawnSeat = !isLurking && hasDrawnSeat(seating, currentUser.id);
  const anchorId = useTableAnchor(room.id, sessionId, drawnSeat, isActive && connection === 'live');
  const [stageFailure, setStageFailure] = useState<StageFailure | null>(null);
  const showStage = Boolean(anchorId) && stageView === '3d';
  const [Stage, setStage] = useState<typeof import('./SeatedStage').SeatedStage | 'unavailable' | 'retry'>();
  useEffect(() => {
    // Defer the scene until the live room confirms it can offer a seated view.
    if (!anchorId || (Stage && Stage !== 'retry')) return;
    let current = true;
    // A separate module URL gives the retry a fresh browser fetch after a chunk failure.
    // shortcut: one fresh URL, and shared chunks keep theirs; reload the page if that proves too little.
    const load = Stage === 'retry'
      ? import.meta.glob<typeof import('./SeatedStage')>('./SeatedStage.tsx', { query: '?retry' })['./SeatedStage.tsx']()
      : import('./SeatedStage');
    void load.then(
      ({ SeatedStage }) => { if (current) setStage(() => SeatedStage); },
      () => { if (current) setStage('unavailable'); },
    );
    return () => { current = false; };
  }, [anchorId, Stage]);

  useEffect(() => {
    if (showStage && Stage === 'unavailable') {
      setStageFailure('error');
      onStageViewChange?.('2d');
    }
  }, [showStage, Stage, onStageViewChange]);

  const isAdminVisit = isAdminVisitProp ?? contextAdminVisit;
  const isStaff = myRole === 'host' || myRole === 'moderator';
  const [dialog, setDialog] = useState<RoomDialogState>(null);
  const deepFocusDescriptionId = useId();
  const [deepFocusConfirmOpen, setDeepFocusConfirmOpen] = useState(false);
  const [isPlanDialogOpen, setIsPlanDialogOpen] = useState(false);
  const planOpenerRef = useRef<HTMLButtonElement | null>(null);
  const [isCallColumnFolded, setIsCallColumnFolded] = useState(false);
  const [flatPeopleFolded, setFlatPeopleFolded] = useState(false);
  const [stagePeopleFolded, setStagePeopleFolded] = useState(true);
  const [stageChatOpen, setStageChatOpen] = useState(false);
  const [isInsightOpen, setIsInsightOpen] = useState(false);
  const [rightTab, setRightTab] = useState<'chat' | 'questions'>(() =>
    activeTab === 'questions' ? 'questions' : 'chat',
  );
  const [playbackCallbacks] = useState(() => new Set<() => void>());
  const [blockedAudioIds, setBlockedAudioIds] = useState<Set<string>>(() => new Set());
  const handleAudioPlaybackBlocked = useCallback((trackId: string, blocked: boolean) => {
    setBlockedAudioIds((prev) => {
      const has = prev.has(trackId);
      if (blocked === has) return prev;
      const next = new Set(prev);
      if (blocked) next.add(trackId);
      else next.delete(trackId);
      return next;
    });
  }, []);

  const [deviceErrorOrder, setDeviceErrorOrder] = useState<DeviceSourceKey[]>([
    'microphone',
    'camera',
    'screen_share',
  ]);
  const prevSourceErrorsRef = useRef<Record<DeviceSourceKey, string | null>>({
    microphone: null,
    camera: null,
    screen_share: null,
  });
  const bumpDeviceErrorOrder = useCallback((key: DeviceSourceKey) => {
    setDeviceErrorOrder((prev) =>
      prev[0] === key ? prev : [key, ...prev.filter((k) => k !== key)],
    );
  }, []);

  useEffect(() => {
    const sources = callState?.sources;
    if (!sources) return;
    for (const key of ['microphone', 'camera', 'screen_share'] as const) {
      const nextCode = sources[key].errorCode;
      const prevCode = prevSourceErrorsRef.current[key];
      if (
        (nextCode === 'denied' || nextCode === 'busy' || nextCode === 'unavailable') &&
        prevCode !== nextCode
      ) {
        bumpDeviceErrorOrder(key);
      }
      prevSourceErrorsRef.current[key] = nextCode ?? null;
    }
  }, [
    callState?.sources,
    callState?.sources?.microphone.errorCode,
    callState?.sources?.camera.errorCode,
    callState?.sources?.screen_share.errorCode,
    bumpDeviceErrorOrder,
  ]);

  const prevDeepFocusRef = useRef(Boolean(isDeepFocus));
  const exitFocusButtonRef = useRef<HTMLButtonElement | null>(null);
  const deepFocusButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const prev = prevDeepFocusRef.current;
    const next = Boolean(isDeepFocus);
    prevDeepFocusRef.current = next;
    if (!prev && next) {
      exitFocusButtonRef.current?.focus();
    } else if (prev && !next) {
      (deepFocusButtonRef.current ?? roomTitleRef.current)?.focus();
    }
  }, [isDeepFocus]);

  const roomTitleRef = useRef<HTMLHeadingElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const peopleListRef = useRef<HTMLDivElement | null>(null);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const questionsListRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const chatTabRef = useRef<HTMLButtonElement>(null);
  const stageToggleRef = useRef<HTMLButtonElement>(null);
  const goalsAndTimerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<HTMLDivElement>(null);
  const railRefs = useRef<Partial<Record<'chat' | 'questions', HTMLButtonElement | null>>>({});
  const peopleCollapseBtnRef = useRef<HTMLButtonElement | null>(null);
  const peopleExpandBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogOpenerRef = useRef<HTMLElement | null>(null);
  const dialogFallbackRef = useRef<HTMLElement | null>(null);
  const viewRef = useRef({ activeTab, rightTab, onSelectMobileTab });
  viewRef.current = { activeTab, rightTab, onSelectMobileTab };

  useEffect(() => {
    setFlatPeopleFolded(false);
    setStagePeopleFolded(true);
    setStageChatOpen(false);
  }, [room.id]);

  useEffect(() => {
    if (activeTab === 'chat' || activeTab === 'questions') {
      setRightTab(activeTab);
    }
  }, [activeTab]);

  useLayoutEffect(() => {
    if (!focusFolded) return;
    const view = viewRef.current;
    const panel = panelRef.current;
    if (panel?.contains(document.activeElement)) {
      railRefs.current[view.rightTab]?.focus();
      // Below lg the rail is hidden and takes no focus: the Video button is the bar there.
      if (panel.contains(document.activeElement)) {
        document
          .querySelector<HTMLElement>('nav[aria-label="Study room views"] [data-view="video"]')
          ?.focus();
      }
    }
    if (view.activeTab === 'chat' || view.activeTab === 'questions') {
      view.onSelectMobileTab('video');
    }
  }, [focusFolded]);

  useEffect(() => {
    if (!setVisibleRemoteUsers) return;
    if (isDeepFocus) {
      setVisibleRemoteUsers([]);
      return;
    }
    setVisibleRemoteUsers(
      participants.filter((p) => p.userId !== currentUser.id).map((p) => p.userId),
    );
  }, [currentUser.id, isDeepFocus, participants, setVisibleRemoteUsers]);

  useEffect(() => {
    if (autoOpenInvite && room.visibility !== 'public' && isStaff) {
      dialogOpenerRef.current = null;
      dialogFallbackRef.current = roomTitleRef.current;
      setDialog({ kind: 'invite' });
      onConsumeAutoOpenInvite?.();
    }
  }, [autoOpenInvite, isStaff, onConsumeAutoOpenInvite, room.visibility]);

  const peopleFolded = showStage ? stagePeopleFolded : flatPeopleFolded;
  const setPeopleFolded = showStage ? setStagePeopleFolded : setFlatPeopleFolded;
  // Below lg the tabs decide what shows; the folds are desktop classes only.
  const isDesktop = useSyncExternalStore(subscribeDesktop, matchesDesktop);
  const [previousStage, setPreviousStage] = useState(showStage);
  // Capture focus while outgoing controls are still mounted.
  const focused = document.activeElement;
  if (previousStage !== showStage) {
    setPreviousStage(showStage);
    if (showStage && isDesktop && !focusFolded && panelRef.current?.contains(focused)) {
      setStageChatOpen(true);
    }
  }

  // Focus mode folds chat in either view.
  const chatFolded = focusFolded || (showStage && !stageChatOpen);
  const restoreRailFocus = !chatFolded && focused !== null &&
    (focused === railRefs.current.chat || focused === railRefs.current.questions);
  const restoreToggleFocus = !anchorId && focused !== null && focused === stageToggleRef.current;
  useLayoutEffect(() => {
    if (document.activeElement !== document.body) return;
    if (restoreRailFocus && isDesktop) chatTabRef.current?.focus();
    if (restoreToggleFocus || (restoreRailFocus && document.activeElement === document.body)) {
      roomTitleRef.current?.focus();
    }
  }, [isDesktop, restoreRailFocus, restoreToggleFocus]);

  function openChat(): void {
    openPanel();
    setStageChatOpen(true);
  }

  const chatInView = isDesktop ? !chatFolded && rightTab === 'chat' : activeTab === 'chat';
  const latestMessage = messages.at(-1);
  const [seenChat, setSeenChat] = useState(() => advanceChatReadMarker(undefined, messages));
  if (chatInView || !showStage) {
    const nextSeen = advanceChatReadMarker(seenChat, messages);
    if (nextSeen !== seenChat) setSeenChat(nextSeen);
  }
  const unreadChat = showStage && !chatInView && latestMessage !== undefined &&
    latestMessage.senderUserId !== currentUser.id && isNewChatMessage(latestMessage, seenChat);

  function restoreDialogFocus(useFallback = false) {
    if (!useFallback && dialogOpenerRef.current?.isConnected) {
      dialogOpenerRef.current.focus();
    } else if (dialogFallbackRef.current?.isConnected) {
      dialogFallbackRef.current.focus();
    } else {
      roomTitleRef.current?.focus();
    }
    dialogOpenerRef.current = null;
    dialogFallbackRef.current = null;
  }

  useEffect(() => {
    if (!dialog) return;
    let shouldClose = false;
    if (dialog.kind === 'invite' && room.visibility !== 'public' && !isStaff) {
      shouldClose = true;
    } else if (dialog.kind === 'manage' && !isStaff) {
      shouldClose = true;
    } else if (dialog.kind === 'confirm') {
      const liveTarget = participants.find((p) => p.userId === dialog.target.userId);
      const allowed = memberActions(
        { userId: currentUser.id, role: myRole },
        { userId: dialog.target.userId, role: liveTarget?.role ?? dialog.target.role },
      );
      if (!allowed.includes(dialog.action)) {
        shouldClose = true;
      }
    } else if (dialog.kind === 'confirm_delete_message') {
      const msg =
        messages.find((m) => m.id === dialog.messageId) ??
        questions.find((q) => q.acceptedAnswer?.messageId === dialog.messageId)?.acceptedAnswer;
      const allowed =
        msg &&
        canDelete({
          isAuthor: msg.senderUserId === currentUser.id,
          isHost: myRole === 'host',
          isModerator: myRole === 'moderator',
          isWatching: isLurking,
        });
      if (!allowed) {
        shouldClose = true;
      }
    } else if (dialog.kind === 'confirm_delete_question') {
      const q = questions.find((item) => item.id === dialog.questionId);
      const allowed =
        q &&
        canDelete({
          isAuthor: askedIds.includes(q.id),
          isHost: myRole === 'host',
          isModerator: myRole === 'moderator',
          isWatching: isLurking,
        });
      if (!allowed) {
        shouldClose = true;
      }
    } else if (dialog.kind === 'report') {
      if (
        dialog.target.targetType === 'message' &&
        !messages.some((m) => m.id === dialog.target.targetId) &&
        !questions.some((q) => q.acceptedAnswer?.messageId === dialog.target.targetId)
      ) {
        shouldClose = true;
      } else if (
        dialog.target.targetType === 'question' &&
        !questions.some((q) => q.id === dialog.target.targetId)
      ) {
        shouldClose = true;
      }
    }
    if (shouldClose) {
      setDialog(null);
      queueMicrotask(() => {
        restoreDialogFocus(true);
      });
    }
  }, [
    askedIds,
    currentUser.id,
    dialog,
    isLurking,
    isStaff,
    messages,
    myRole,
    participants,
    questions,
    room.visibility,
  ]);

  const access = useRoomAccess({
    roomId: room.id,
    isStaff,
    accessEnabled:
      isActive &&
      isStaff &&
      ((dialog?.kind === 'invite' && room.visibility !== 'public') || dialog?.kind === 'manage'),
    reportsEnabled: isActive && isStaff && dialog?.kind === 'manage',
  });

  async function handleMemberAction(
    action: MemberAction,
    target: { userId: string; name: string; role: Role },
    triggerEl: HTMLButtonElement | null,
  ) {
    if (action === 'promote' || action === 'demote') {
      const res = await access.runMemberCommand(target.userId, {
        role: action === 'promote' ? 'moderator' : 'member',
      });
      if (!res.ok && res.message) {
        toast(res.message);
      }
      return;
    }
    if (action === 'kick' || action === 'ban') {
      dialogOpenerRef.current = triggerEl;
      dialogFallbackRef.current = peopleListRef.current;
      setDialog({ kind: 'confirm', action, target });
      return;
    }
    if (action === 'report') {
      dialogOpenerRef.current = triggerEl;
      dialogFallbackRef.current = peopleListRef.current;
      setDialog({
        kind: 'report',
        target: {
          targetType: 'user',
          targetId: target.userId,
          previewText: target.name,
          title: `Report ${target.name}`,
        },
      });
    }
  }

  function handlePinMessage(
    message: { id: string; body: string; senderName: string | null },
    triggerEl: HTMLButtonElement | null,
    fallback: HTMLElement | null,
  ) {
    dialogOpenerRef.current = triggerEl;
    dialogFallbackRef.current = fallback;
    setDialog({
      kind: 'pin',
      target: {
        messageId: message.id,
        body: message.body,
        contributorName: message.senderName || 'Deleted user',
      },
    });
  }

  function handleMessageAction(
    action: ContentAction,
    message: RoomMessage,
    triggerEl: HTMLButtonElement | null,
  ) {
    dialogOpenerRef.current = triggerEl;
    dialogFallbackRef.current = chatListRef.current;
    if (action === 'delete') {
      setDialog({ kind: 'confirm_delete_message', messageId: message.id });
    } else if (action === 'report') {
      setDialog({
        kind: 'report',
        target: {
          targetType: 'message',
          targetId: message.id,
          previewText: message.body,
          title: 'Report this message',
        },
      });
    }
  }

  function handleQuestionAction(
    action: ContentAction,
    question: Question,
    triggerEl: HTMLButtonElement | null,
  ) {
    dialogOpenerRef.current = triggerEl;
    dialogFallbackRef.current = questionsListRef.current;
    if (action === 'delete') {
      setDialog({ kind: 'confirm_delete_question', questionId: question.id });
    } else if (action === 'report') {
      setDialog({
        kind: 'report',
        target: {
          targetType: 'question',
          targetId: question.id,
          previewText: question.body,
          title: 'Report this question',
        },
      });
    }
  }

  const isReconnecting = connection === 'reconnecting';
  const isLoggedVisit = useLoggedVisit();
  const [dismissedSessionId, setDismissedSessionId] = useState<string | null>(null);
  const [isGoalFormOpen, setIsGoalFormOpen] = useState(false);
  const [goalFormFocusKey, setGoalFormFocusKey] = useState(0);
  const [askAnonymous, setAskAnonymous] = useState(false);
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<string[]>([]);
  const [focusQuestionRequest, setFocusQuestionRequest] = useState<{
    id: string;
    seq: number;
  } | null>(null);

  const myGoals = goalsByUserId[currentUser.id] ?? [];
  const stripDismissed = dismissedSessionId !== null && dismissedSessionId === sessionId;
  const showGoalStrip = !isLurking && myGoals.length === 0 && !stripDismissed && !isGoalFormOpen;
  const openQuestionCount = focusHolding ? 0 : openCount(questions);

  function handleSelectMobileTab(tab: MobileTab): void {
    if (tab === 'chat' || tab === 'questions') openChat();
    if (tab === 'people') setPeopleFolded(false);
    onSelectMobileTab(tab);
  }

  function handleCollapsePeople(): void {
    flushSync(() => {
      setPeopleFolded(true);
      if (activeTab === 'people') onSelectMobileTab('video');
    });
    peopleExpandBtnRef.current?.focus();
  }

  function handleExpandPeople(): void {
    flushSync(() => {
      setPeopleFolded(false);
    });
    peopleCollapseBtnRef.current?.focus();
  }

  function handleOpenFromRail(tab: 'chat' | 'questions'): void {
    flushSync(() => {
      openChat();
      setRightTab(tab);
    });
    panelRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }

  function handleOpenGoalForm(): void {
    setPeopleFolded(false);
    setIsGoalFormOpen(true);
    setGoalFormFocusKey((k) => k + 1);
    onSelectMobileTab('people');
  }

  function handleOpenQuestion(questionId: string): void {
    setRightTab('questions');
    handleSelectMobileTab('questions');
    setExpandedQuestionIds((prev) =>
      prev.includes(questionId) ? prev : [...prev, questionId],
    );
    setFocusQuestionRequest((prev) => ({ id: questionId, seq: (prev?.seq ?? 0) + 1 }));
  }

  function handleToggleExpandQuestion(questionId: string): void {
    setExpandedQuestionIds((prev) =>
      prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId],
    );
  }

  const confirmedMicOn = callState?.sources.microphone.status === 'active';
  const confirmedCameraOn = callState?.sources.camera.status === 'active';
  const confirmedScreenSharing = callState?.sources.screen_share.status === 'active';

  const mappedCallStatus: CallLifecycleView['status'] = (() => {
    const status = callState?.status ?? 'idle';
    if (status === 'joining' || status === 'reconnecting') return 'connecting';
    if (status === 'connected') return 'connected';
    if (status === 'failed' && callState?.anotherTabActive) return 'idle';
    if (status === 'failed' || status === 'timed_out') return 'error';
    return 'idle';
  })();

  const callError =
    (callState?.status === 'revoked' && !callState.revocationPending
      ? { message: 'Your call access ended.', retryable: false }
      : mapCallError(callState?.errorCode)) ??
    (!isLurking && callState?.status === 'connected'
      ? mapDeviceError(callState.sources, deviceErrorOrder)
      : null);

  const callView: CallLifecycleView = {
    status: mappedCallStatus,
    inCallCount: callState?.inCallCount ?? 0,
    audioPlaybackBlocked: Boolean(callState?.audioPlaybackBlocked) || blockedAudioIds.size > 0,
    pendingDisconnect: callState?.revocationPending ?? false,
    anotherTabActive: callState?.anotherTabActive ?? false,
    error: callError,
  };

  const timerView: CallTimerView | null = pomodoroState
    ? {
        formattedTime: formattedPomodoroTime,
        cycleLabel: timerName(pomodoroState.cycleType),
        phaseLabel: roomPhase ? PHASE_NAMES[roomPhase] : null,
        kind: pomodoroState.cycleType,
        paused: pomodoroState.status === 'paused',
      }
    : null;

  const callParticipants: CallTileParticipant[] = useMemo(() => {
    const mapped = participants.map((p) => {
      const isSelf = p.userId === currentUser.id;
      const peer = callState?.peersByUserId?.[p.userId];
      const peerSources = peer?.sources ?? [];
      const tileMicOn = isSelf ? confirmedMicOn : peerSources.includes('microphone');
      const tileCameraOn = isSelf ? confirmedCameraOn : peerSources.includes('camera');
      const videoTrack = isSelf ? callState?.localCameraTrack : (peer?.videoTrack ?? null);
      const displayName = isSelf ? 'You' : p.displayName || p.username;
      return {
        userId: p.userId,
        displayName,
        avatarUrl: p.avatarUrl,
        isSelf,
        isMicOn: tileMicOn,
        isCameraOn: tileCameraOn,
        connected: p.connected,
        videoNode:
          tileCameraOn && videoTrack ? (
            <MediaTrackVideo
              track={videoTrack}
              muted={isSelf}
              label={`${displayName} camera`}
            />
          ) : undefined,
      };
    });

    if (!isLurking && !mapped.some((p) => p.userId === currentUser.id)) {
      const localTrack = callState?.localCameraTrack ?? null;
      mapped.unshift({
        userId: currentUser.id,
        displayName: 'You',
        avatarUrl: currentUser.avatarUrl,
        isSelf: true,
        isMicOn: confirmedMicOn,
        isCameraOn: confirmedCameraOn,
        connected: true,
        videoNode:
          confirmedCameraOn && localTrack ? (
            <MediaTrackVideo
              track={localTrack}
              muted
              label="You camera"
            />
          ) : undefined,
      });
    }

    return mapped;
  }, [
    callState?.localCameraTrack,
    callState?.peersByUserId,
    confirmedCameraOn,
    confirmedMicOn,
    currentUser.avatarUrl,
    currentUser.id,
    isLurking,
    participants,
  ]);

  const sharedScreen: SharedScreenView | null = useMemo(() => {
    if (isLurking) return null;
    if (confirmedScreenSharing && callState?.localScreenTrack) {
      return {
        presenterId: currentUser.id,
        presenterName: 'You',
        isLocal: true,
        contentNode: (
          <MediaTrackVideo
            track={callState.localScreenTrack}
            muted
            className="h-full w-full object-contain bg-surface"
            label="Your shared screen"
          />
        ),
      };
    }
    const peers = callState?.peersByUserId ?? {};
    for (const [peerUserId, peer] of Object.entries(peers)) {
      if (peer.sources.includes('screen_share') || peer.screenTrack) {
        const match = participants.find((p) => p.userId === peerUserId);
        const presenterName =
          match?.displayName || match?.username || seenNames[peerUserId] || 'Participant';
        return {
          presenterId: peerUserId,
          presenterName,
          isLocal: false,
          contentNode: peer.screenTrack ? (
            <MediaTrackVideo
              track={peer.screenTrack}
              className="h-full w-full object-contain bg-surface"
              label={`${presenterName} shared screen`}
            />
          ) : undefined,
        };
      }
    }
    return null;
  }, [
    callState?.localScreenTrack,
    callState?.peersByUserId,
    confirmedScreenSharing,
    currentUser.id,
    isLurking,
    participants,
    seenNames,
  ]);

  const cameraPreview: CameraPreviewView = {
    status:
      callState?.sources.camera.status === 'requesting'
        ? 'loading'
        : callState?.sources.camera.status === 'previewing'
          ? 'open'
          : 'closed',
    previewNode: callState?.localPreviewTrack ? (
      <MediaTrackVideo
        track={callState.localPreviewTrack}
        muted
        label="Private camera preview"
      />
    ) : undefined,
  };

  const watchView: CallWatchView = {
    count: viewerCount,
    watchers: isHost ? watchers : undefined,
    previewLocked: isHost ? !(previewEnabled ?? true) : undefined,
    previewPending: isHost ? Boolean(previewPending) : undefined,
  };

  const extraMoreItems: CallExtraMenuItem[] = [
    {
      id: 'people',
      label: `People (${visibleCount})`,
      onSelect: () => {
        setPeopleFolded(false);
        onSelectMobileTab('people');
      },
    },
    {
      id: 'questions',
      label: openQuestionCount > 0 ? `Questions (${openQuestionCount})` : 'Questions',
      onSelect: () => {
        openChat();
        setRightTab('questions');
        onSelectMobileTab('questions');
      },
    },
  ];
  if (showStage) {
    extraMoreItems.push(
      {
        id: 'goals-and-timer',
        label: 'Goals and timer',
        onSelect: () => onSelectMobileTab('video'),
        onCloseAutoFocus: () => {
          const controls = goalsAndTimerRef.current;
          // The tiles come first in 3D, so aim at the timer rather than the group's top.
          (timerRef.current ?? controls)?.scrollIntoView?.({ block: 'nearest' });
          controls?.focus({ preventScroll: true });
        },
      },
      { id: 'insight', label: 'Room insight', onSelect: () => setIsInsightOpen(true) },
    );
  }
  if (isStaff || room.visibility === 'public') {
    extraMoreItems.push({
      id: 'invite',
      label: 'Invite',
      onSelect: () => {
        access.setActionError('');
        dialogOpenerRef.current = moreButtonRef.current;
        dialogFallbackRef.current = roomTitleRef.current;
        setDialog({ kind: 'invite' });
      },
    });
  }
  if (isStaff) {
    extraMoreItems.push({
      id: 'manage',
      label: 'Manage room',
      onSelect: () => {
        access.setActionError('');
        dialogOpenerRef.current = moreButtonRef.current;
        dialogFallbackRef.current = roomTitleRef.current;
        setDialog({ kind: 'manage' });
      },
    });
  }
  if (isHost) {
    extraMoreItems.push({
      id: 'close-room',
      label: isClosingRoom ? 'Closing...' : 'Close room',
      disabled: isClosingRoom,
      onSelect: onCloseRoom,
    });
  }

  function handleRequestDeepFocus(): void {
    const status = callState?.status ?? 'idle';
    if (status === 'connected' || status === 'joining' || status === 'reconnecting') {
      setDeepFocusConfirmOpen(true);
      return;
    }
    void enterDeepFocus?.();
  }

  const phaseDescription = isBreakLive(pomodoroState)
    ? BREAK_OPEN_TEXT
    : roomPhase
      ? PHASE_DESCRIPTIONS[roomPhase]
      : null;

  const insight = (
    <>
      <p className="mt-2 text-sm text-fg-muted">
        {buildGroupStatusSummary(participants)}
      </p>
      {!isLurking && myPresence?.activity && (
        <p className="mt-2 text-xs text-fg">
          Your activity: <span className="font-bold">{myPresence.activity}</span>
        </p>
      )}
    </>
  );

  // Keyed, so the tiles move without remounting: under the scene in 3D, after the timer in 2D.
  const phoneTiles = (media: React.ReactNode) => media && (
    <div key="phone-media" className="-mx-4">{media}</div>
  );

  const goalStrip = showGoalStrip && (
    <GoalStrip
      onSetGoals={handleOpenGoalForm}
      onDismiss={() => setDismissedSessionId(sessionId)}
    />
  );

  const studyArea = (phoneMedia?: React.ReactNode) => (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {isLoggedVisit && (
        <p className="shrink-0 bg-surface-2 border-b border-line px-4 lg:px-6 py-2 text-xs text-fg-muted">
          Admin visit. This entry is logged with your reason.
        </p>
      )}

      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className={
          isReconnecting
            ? 'shrink-0 bg-warning-tint border-b border-line px-4 lg:px-6 py-2 text-xs font-bold text-warning flex items-center gap-2'
            : 'sr-only'
        }
      >
        {isReconnecting && (
          <>
            <WifiOff size={16} className="shrink-0" aria-hidden="true" />
            <span>{ROOM_MESSAGES.RECONNECTING_BANNER}</span>
          </>
        )}
        <div className="sr-only">
          {statusLog.map((entry) => (
            <p key={entry.id}>{entry.text}</p>
          ))}
        </div>
      </div>

      <div
        className={`flex-1 min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden ${
          peopleFolded
            ? chatFolded
              ? 'lg:grid-cols-[72px_minmax(0,1fr)_72px] xl:grid-cols-[88px_minmax(0,1fr)_88px]'
              : 'lg:grid-cols-[72px_minmax(0,1fr)_320px] xl:grid-cols-[88px_minmax(0,1fr)_344px]'
            : chatFolded
              ? 'lg:grid-cols-[216px_minmax(0,1fr)_72px] xl:grid-cols-[240px_minmax(0,1fr)_88px]'
              : 'lg:grid-cols-[216px_minmax(0,1fr)_320px] xl:grid-cols-[240px_minmax(0,1fr)_344px]'
        }`}
      >
        {peopleFolded && (
          <PeopleToggle
            visibleCount={visibleCount}
            panelId="room-people-panel"
            onExpand={handleExpandPeople}
            buttonRef={peopleExpandBtnRef}
          />
        )}

        <ParticipantsSidebar
          panelId="room-people-panel"
          isFolded={peopleFolded}
          onCollapse={handleCollapsePeople}
          collapseButtonRef={peopleCollapseBtnRef}
          roomId={room.id}
          currentUser={currentUser}
          participants={participants}
          visibleCount={visibleCount}
          isLurking={isLurking}
          isHost={isHost}
          myRole={myRole}
          myStatus={myStatus}
          myPresence={myPresence}
          isUpdatingPresence={isUpdatingPresence}
          presenceError={presenceError}
          onClearPresenceError={onClearPresenceError}
          busyMemberKey={access.busyKey}
          listRef={peopleListRef}
          onMemberAction={(action, target, triggerEl) =>
            void handleMemberAction(action, target, triggerEl)
          }
          onSetStatus={onSetStatus}
          onUpdatePresence={onUpdatePresence}
          isMicOn={confirmedMicOn}
          isCameraOn={confirmedCameraOn}
          activeTab={activeTab}
          goalsByUserId={goalsByUserId}
          seenNames={seenNames}
          stripDismissed={stripDismissed}
          isGoalFormOpen={isGoalFormOpen}
          goalFormFocusKey={goalFormFocusKey}
          onOpenGoalForm={handleOpenGoalForm}
          onCloseGoalForm={() => setIsGoalFormOpen(false)}
          onSetGoals={onSetGoals}
          onToggleGoal={onToggleGoal}
        />

        <section
          tabIndex={0}
          aria-label="Room video and insights"
          className={`min-h-0 min-w-0 overflow-y-auto ${
            showStage
              // The scene runs edge to edge; what follows it keeps the usual margin.
              ? `flex-col gap-4 [&>:not([data-phase]):last-child]:mb-4 [&>:not([data-phase])]:mx-4 lg:[&>:not([data-phase])]:mx-6 ${activeTab === 'video' ? 'flex' : 'hidden lg:flex'}`
              : `space-y-4 p-4 lg:p-6 ${activeTab === 'video' ? 'block' : 'hidden lg:block'}`
          }`}
        >
          {isOlderTab && (
            <p
              id="older-tab-line"
              className={`rounded-xl bg-surface-2 px-4 py-3 text-sm text-fg-muted flex items-center gap-3 ${
                showStage ? 'order-first mt-4 shrink-0' : ''
              }`}
            >
              <MonitorSmartphone size={20} className="shrink-0" aria-hidden="true" />
              Sound, mic and camera work in your other tab.
            </p>
          )}

          <div
            ref={goalsAndTimerRef}
            role="group"
            aria-label="Goals and timer"
            tabIndex={showStage ? -1 : undefined}
            className={`shrink-0 flex flex-col gap-2 lg:gap-4 ${showStage ? 'max-lg:-mt-4' : ''}`}
          >
            {showStage && phoneTiles(phoneMedia)}
            {(canControl || roomPhase !== null || pomodoroState !== null) && (
              <div
                ref={timerRef}
                className="rounded-2xl bg-surface-1 border border-line px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {roomPhase === null ? (
                    <Badge variant="neutral">Chill room</Badge>
                  ) : canControl ? (
                    <div className="flex flex-wrap gap-1 bg-surface-2 p-1 rounded-xl">
                      {PHASES.map((ph) => (
                        <button
                          key={ph}
                          type="button"
                          aria-label={PHASE_NAMES[ph]}
                          aria-pressed={roomPhase === ph}
                          onClick={() => onSetPhase(ph)}
                          className={`min-h-11 min-w-11 px-1 lg:px-3 rounded-lg text-xs font-bold ${
                            roomPhase === ph
                              ? `${PHASE_COLORS[ph]} ${PHASE_PRESS_COLORS[ph]}`
                              : 'text-fg-muted hover:text-fg hover:bg-surface-3 active:bg-surface-1'
                          }`}
                        >
                          <span className="inline-block lowercase first-letter:uppercase">{ph}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <Badge
                      variant={
                        roomPhase === 'PROBLEM' ? 'warning' : roomPhase === 'SOLUTION' ? 'success' : 'info'
                      }
                    >
                      <span className="inline-block lowercase first-letter:uppercase">{roomPhase}</span>
                    </Badge>
                  )}
                  {phaseDescription && (
                    <p className="text-xs text-fg-muted min-w-0">{phaseDescription}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canControl && pomodoroState && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={pomodoroState.status === 'running' ? 'Pause Pomodoro' : 'Resume Pomodoro'}
                        title={pomodoroState.status === 'running' ? 'Pause Pomodoro' : 'Resume Pomodoro'}
                        onClick={onTogglePomodoro}
                      >
                        {pomodoroState.status === 'running' ? <Pause size={18} /> : <Play size={18} />}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Cancel Pomodoro"
                        title="Cancel Pomodoro"
                        onClick={onCancelPomodoro}
                      >
                        <StopCircle size={18} />
                      </Button>
                    </>
                  )}

                  {canControl && !pomodoroState && (
                    <DropdownMenu
                      modal={false}
                      open={isActive && showPomodoroMenu}
                      onOpenChange={onPomodoroMenuOpenChange}
                    >
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="secondary"
                          size="icon"
                          aria-label="Start Pomodoro"
                          title="Start Pomodoro"
                        >
                          <Timer size={20} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={16}>
                        {[
                          { heading: 'Start timer', presets: POMODORO_PRESETS.slice(0, 3), divider: false },
                          { heading: 'Longer focus', presets: POMODORO_PRESETS.slice(3), divider: true },
                        ].map(({ heading, presets, divider }) => (
                          <React.Fragment key={heading}>
                            <DropdownMenuLabel
                              className={
                                divider
                                  ? 'text-xs font-bold text-fg-muted px-2 py-2 border-t border-line mt-1 pt-2'
                                  : 'text-xs font-bold text-fg-muted px-2 py-2'
                              }
                            >
                              {heading}
                            </DropdownMenuLabel>
                            {presets.map(([type, mins, label]) => (
                              <DropdownMenuItem
                                key={`${type}-${mins}`}
                                onSelect={() => onStartPomodoro(type, mins)}
                              >
                                {label}
                              </DropdownMenuItem>
                            ))}
                          </React.Fragment>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {pomodoroState && <FocusSwitch checked={focusEnabled} onCheckedChange={setFocusEnabled} />}
                </div>
              </div>
            )}
            {!showStage && phoneTiles(phoneMedia)}
            {goalStrip}
          </div>

          {stageFailure && (
            <p role="status" className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-fg-muted">
              {STAGE_FAILURE_TEXT[stageFailure]}
            </p>
          )}

          {showStage && anchorId ? (
            // Only while this page shows, so the app never draws two scenes.
            isActive && (typeof Stage === 'function' ? (
              <Stage
                anchorId={anchorId}
                title={room.title}
                seating={seating}
                selfId={currentUser.id}
                onFail={(failure) => {
                  setStageFailure(failure);
                  onStageViewChange?.('2d');
                }}
              />
            ) : stageLoading)
          ) : (
            <Card>
              <CardTitle>Room insight</CardTitle>
              {insight}
            </Card>
          )}
        </section>

        {/* Folded with classes only: unmounting would lose the drafts. */}
        <div
          ref={panelRef}
          id="room-side-panel"
          className={`bg-surface-1 lg:border-l border-line flex-col min-h-0 min-w-0 overflow-hidden ${
            activeTab === 'chat' || activeTab === 'questions' ? 'flex' : 'hidden'
          } ${chatFolded ? 'lg:hidden' : 'lg:flex'}`}
        >
          <Tabs
            value={rightTab}
            onValueChange={(value) => {
              const next = value === 'questions' ? 'questions' : 'chat';
              setRightTab(next);
              if (activeTab === 'chat' || activeTab === 'questions') {
                onSelectMobileTab(next);
              }
            }}
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <div className="hidden lg:block shrink-0 p-3 border-b border-line">
              <TabsList className="w-full">
                <TabsTrigger ref={chatTabRef} value="chat">Chat</TabsTrigger>
                <TabsTrigger value="questions">
                  <span>Questions</span>
                  {openQuestionCount > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full bg-primary-tint text-primary px-2 h-6 text-xs tabular-nums">
                      {openQuestionCount}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent
              value="chat"
              forceMount
              className={
                rightTab === 'chat' ? 'flex-1 min-h-0 flex flex-col overflow-hidden' : 'hidden'
              }
            >
              <ChatPanel
                isActive={isActive}
                isVisible={chatInView}
                activeTab={activeTab}
                chatLocked={chatLocked}
                isLurking={isLurking}
                messages={messages}
                outbox={outbox}
                currentUser={currentUser}
                isLive={connection === 'live'}
                chatContext={chatContext}
                chatInput={chatInput}
                questions={questions}
                hasOlder={hasOlder}
                reachedStart={reachedStart}
                older={older}
                missedSince={missedSince}
                lastOlderAddedCount={lastOlderAddedCount}
                onLoadOlderMessages={() => void loadOlderMessages()}
                onChatContextChange={onChatContextChange}
                onChatInputChange={onChatInputChange}
                onSendMessage={onSendMessage}
                onReaction={onReaction}
                onRetryMessage={onRetryMessage}
                onDeleteMessage={onDeleteMessage}
                onOpenQuestion={handleOpenQuestion}
                myRole={myRole}
                mentionCandidates={mentionCandidates}
                scrollContainerRef={chatListRef}
                onMessageAction={handleMessageAction}
                onPinMessage={
                  isAdminVisit
                    ? undefined
                    : (message, triggerEl) =>
                        handlePinMessage(message, triggerEl, chatListRef.current)
                }
              />
            </TabsContent>

            <TabsContent
              value="questions"
              forceMount
              className={
                rightTab === 'questions'
                  ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                  : 'hidden'
              }
            >
              <QuestionsPanel
                roomId={room.id}
                sessionId={sessionId}
                selfName={currentUser.displayName || currentUser.username}
                currentUserId={currentUser.id}
                mentionCandidates={mentionCandidates}
                isLurking={isLurking}
                canControl={canControl}
                isLive={connection === 'live'}
                chatLocked={chatLocked}
                questions={questions}
                askedIds={askedIds}
                votedIds={votedIds}
                messages={messages}
                outbox={outbox}
                hasOlder={hasOlder}
                olderStatus={older.status}
                onLoadOlderMessages={() => void loadOlderMessages()}
                expandedIds={expandedQuestionIds}
                focusQuestionRequest={focusQuestionRequest}
                askAnonymous={askAnonymous}
                onAskAnonymousChange={setAskAnonymous}
                onToggleExpand={handleToggleExpandQuestion}
                onAskQuestion={onAskQuestion}
                onVoteQuestion={onVoteQuestion}
                onAcceptAnswer={onAcceptAnswer}
                onSendAnswer={onSendAnswer}
                onRetryMessage={onRetryMessage}
                onDeleteMessage={onDeleteMessage}
                myRole={myRole}
                listRef={questionsListRef}
                onQuestionAction={handleQuestionAction}
                onMessageAction={handleMessageAction}
                onPinAnswer={
                  isAdminVisit
                    ? undefined
                    : (answer, triggerEl) =>
                        handlePinMessage(answer, triggerEl, questionsListRef.current)
                }
              />
            </TabsContent>
          </Tabs>
        </div>

        {chatFolded && (
          <SideRail
            unreadChat={unreadChat}
            openQuestionCount={openQuestionCount}
            panelId="room-side-panel"
            onOpen={handleOpenFromRail}
            buttonRef={(tab, element) => {
              railRefs.current[tab] = element;
            }}
          />
        )}
      </div>

      <MobileNav
        activeTab={activeTab}
        onSelectMobileTab={handleSelectMobileTab}
        questionOpenCount={openQuestionCount}
        unreadChat={unreadChat}
      />
    </div>
  );

  return (
    <div
      className="h-[calc(100dvh-var(--topbar-h)-64px)] md:h-[calc(100dvh-var(--topbar-h))] flex flex-col overflow-hidden bg-surface"
    >
      {callState?.remoteAudioTracks?.map((track) => (
        <RemoteAudioTrack
          key={track.id}
          track={track}
          playbackCallbacks={playbackCallbacks}
          onPlaybackBlocked={handleAudioPlaybackBlocked}
        />
      ))}

      {isDeepFocus ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 bg-surface text-center">
          <div className="w-full max-w-md rounded-2xl bg-surface-1 border border-line p-6 space-y-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-fg-muted">
                <Moon size={16} aria-hidden="true" />
                <span>Deep focus</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-fg" title={room.title}>
                {room.title}
              </h1>
              <p className="text-xs text-fg-muted">Mic off · Camera off</p>
            </div>

            {timerView && (
              <div className="py-2 space-y-1">
                <p
                  className={`font-mono text-3xl font-bold tabular-nums ${
                    timerView.paused
                      ? 'text-fg-muted'
                      : timerView.kind === 'focus'
                        ? 'text-timer-focus'
                        : 'text-timer-break'
                  }`}
                >
                  {timerView.formattedTime}
                </p>
                <p className="text-xs text-fg-muted">{timerView.cycleLabel}</p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <StudyPlanEntry currentUser={currentUser} />
              <Button
                ref={exitFocusButtonRef}
                type="button"
                variant="default"
                onClick={() => void exitDeepFocus?.()}
              >
                Exit focus
              </Button>
              <Button
                type="button"
                variant="destructive"
                aria-label="Leave room"
                onClick={onLeaveRoom}
              >
                Leave
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0">
          <RoomCallView
            role={isLurking ? 'watch' : isHost ? 'host' : 'member'}
            room={{
              title: room.title,
              onlineCount: connectedCount,
              maxCapacity: room.maxCapacity,
              topic: room.topic ?? undefined,
            }}
            timer={timerView}
            call={callView}
            media={{
              isMicOn: confirmedMicOn,
              isCameraOn: confirmedCameraOn,
              isScreenSharing: confirmedScreenSharing,
              isScreenSharePending: callState?.sources.screen_share.status === 'pending',
              cameraSlotFull: callState?.cameraSlotFull ?? false,
              canShareScreen: !isLurking,
            }}
            participants={callParticipants}
            watch={watchView}
            sharedScreen={sharedScreen}
            cameraPreview={cameraPreview}
            isDeepFocus={Boolean(isDeepFocus)}
            isCallColumnFolded={isCallColumnFolded}
            disabledControls={{
              mic: isOlderTab,
              camera: isOlderTab,
              shareScreen: isOlderTab,
            }}
            studyArea={studyArea}
            unreadChat={unreadChat}
            stage={anchorId ? {
              on: showStage,
              toggleRef: stageToggleRef,
              onToggle: () => {
                setStageFailure(null);
                if (Stage === 'unavailable' && stageFailure) setStage('retry');
                onStageViewChange?.(showStage ? '2d' : '3d');
              },
            } : undefined}
            extraMoreItems={extraMoreItems}
            titleRef={roomTitleRef}
            moreTriggerRef={moreButtonRef}
            deepFocusButtonRef={deepFocusButtonRef}
            callbacks={{
              onJoinCall: () => void joinCall?.(),
              onCancelJoin: () => cancelJoinCall?.(),
              onLeaveCall: () => void leaveCall?.(),
              onPlayAudio: () => {
                playbackCallbacks.forEach((play) => play());
                void playCallAudio?.();
              },
              onToggleMic: (next) => {
                if (next) bumpDeviceErrorOrder('microphone');
                void toggleCallMic?.(next);
              },
              onPreviewCamera: () => {
                bumpDeviceErrorOrder('camera');
                void previewCamera?.();
              },
              onCancelCameraPreview: () => cancelCameraPreview?.(),
              onShareCamera: () => {
                bumpDeviceErrorOrder('camera');
                void shareCamera?.();
              },
              onStopCamera: () => void stopCamera?.(),
              onShareScreen: () => {
                bumpDeviceErrorOrder('screen_share');
                void startScreenShare?.();
              },
              onStopScreenShare: () => void stopScreenShare?.(),
              onKeepListening: () => dismissCameraSlotFull?.(),
              onRetry: () => void joinCall?.(),
              onToggleDeepFocus: (next) => {
                if (next) {
                  handleRequestDeepFocus();
                } else {
                  void exitDeepFocus?.();
                }
              },
              onOpenPlan: (opener) => {
                planOpenerRef.current = opener;
                setIsPlanDialogOpen(true);
              },
              onOpenChat: () => {
                openChat();
                setRightTab('chat');
                onSelectMobileTab('chat');
              },
              onLeaveRoom: onLeaveRoom,
              onTogglePreviewLock: (nextLocked) => void setPreviewLocked?.(nextLocked),
              onFoldChange: setIsCallColumnFolded,
            }}
          />
        </div>
      )}

      <Dialog open={deepFocusConfirmOpen} onOpenChange={setDeepFocusConfirmOpen}>
        <DialogContent
          aria-describedby={deepFocusDescriptionId}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (exitFocusButtonRef.current ?? deepFocusButtonRef.current ?? roomTitleRef.current)?.focus();
          }}
        >
          <div className="space-y-2">
            <DialogTitle className="text-xl font-bold text-fg">
              Leave the call and focus?
            </DialogTitle>
            <p id={deepFocusDescriptionId} className="text-sm text-fg-muted">
              Entering Deep focus ends the call and turns off your mic, camera, and screen share.
            </p>
          </div>
          <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeepFocusConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => {
                setDeepFocusConfirmOpen(false);
                void enterDeepFocus?.();
              }}
            >
              Leave call and focus
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isInsightOpen} onOpenChange={setIsInsightOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle className="text-xl font-bold text-fg">Room insight</DialogTitle>
          {insight}
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={() => setIsInsightOpen(false)}>
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <StudyPlanEntry
        currentUser={currentUser}
        externalTrigger={{ open: isPlanDialogOpen, onOpenChange: setIsPlanDialogOpen, ref: planOpenerRef }}
      />

      <RoomDialogs
        isActive={isActive}
        room={room}
        myUserId={currentUser.id}
        myRole={myRole}
        isLurking={isLurking}
        isStaff={isStaff}
        participants={participants}
        messages={messages}
        questions={questions}
        askedIds={askedIds}
        dialog={dialog}
        roomGroup={roomGroup}
        access={access}
        onDeleteMessage={deleteMessage}
        onDeleteQuestion={deleteQuestion}
        onClose={() => setDialog(null)}
        onRestoreFocus={restoreDialogFocus}
      />
    </div>
  );
};
