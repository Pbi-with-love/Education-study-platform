import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { MonitorSmartphone, WifiOff } from 'lucide-react';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs';
import { useRoomAccess } from '../hooks/useRoomAccess';
import { ROOM_MESSAGES } from '../state/messages';
import {
  canDelete,
  memberActions,
  type ContentAction,
  type MemberAction,
  type Role,
} from '../state/moderation';
import { openCount } from '../state/questions';
import { resolveStudyPresence } from '../state/presence';
import { useRoom, type CommandResult } from '../state/RoomProvider';
import type { ConnectionState, OutboxMessage, RoomMessage } from '../state/roomReducer';
import type { MobileTab, RoomParticipant, StudyPresence } from '../types';
import { useLoggedVisit } from '../state/RoomProvider';
import { RoomHeader } from './RoomHeader';
import { RoomDialogs, type RoomDialogState } from './RoomDialogs';
import { ParticipantsSidebar } from './ParticipantsSidebar';
import { VideoGrid } from './VideoGrid';
import { ChatPanel } from './ChatPanel';
import { MobileNav } from './MobileNav';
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
  isMicOn,
  isCameraOn,
  hasLocalStream,
  bindLocalVideo,
  onToggleMic,
  onToggleCamera,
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
    focusFolded,
    focusHolding,
    openPanel,
    myRole,
    mentionCandidates,
    roomGroup,
    isAdminVisit: contextAdminVisit,
    deleteMessage,
    deleteQuestion,
  } = useRoom();
  const isAdminVisit = isAdminVisitProp ?? contextAdminVisit;
  const isStaff = myRole === 'host' || myRole === 'moderator';
  const [dialog, setDialog] = useState<RoomDialogState>(null);
  const roomTitleRef = useRef<HTMLHeadingElement | null>(null);
  const peopleListRef = useRef<HTMLDivElement | null>(null);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const questionsListRef = useRef<HTMLDivElement | null>(null);
  const dialogOpenerRef = useRef<HTMLElement | null>(null);
  const dialogFallbackRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (autoOpenInvite && room.visibility !== 'public' && isStaff) {
      dialogOpenerRef.current = null;
      dialogFallbackRef.current = roomTitleRef.current;
      setDialog({ kind: 'invite' });
      onConsumeAutoOpenInvite?.();
    }
  }, [autoOpenInvite, isStaff, onConsumeAutoOpenInvite, room.visibility]);

  function restoreDialogFocus() {
    if (dialogOpenerRef.current?.isConnected) {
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
      // An accepted answer can be outside the loaded chat.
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
        restoreDialogFocus();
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
  const [peopleFolded, setPeopleFolded] = useState(false);
  const [isGoalFormOpen, setIsGoalFormOpen] = useState(false);
  const [goalFormFocusKey, setGoalFormFocusKey] = useState(0);
  const [rightTab, setRightTab] = useState<'chat' | 'questions'>('chat');
  const [askAnonymous, setAskAnonymous] = useState(false);
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<string[]>([]);
  const [focusQuestionRequest, setFocusQuestionRequest] = useState<{
    id: string;
    seq: number;
  } | null>(null);

  useEffect(() => {
    if (activeTab === 'chat' || activeTab === 'questions') {
      setRightTab(activeTab);
    }
  }, [activeTab]);

  const myGoals = goalsByUserId[currentUser.id] ?? [];
  const stripDismissed = dismissedSessionId !== null && dismissedSessionId === sessionId;
  const showGoalStrip = !isLurking && myGoals.length === 0 && !stripDismissed && !isGoalFormOpen;
  // The question count waits while Focus Mode holds.
  const openQuestionCount = focusHolding ? 0 : openCount(questions);

  const panelRef = useRef<HTMLDivElement>(null);
  const railRefs = useRef<Partial<Record<'chat' | 'questions', HTMLButtonElement | null>>>({});
  const peopleCollapseBtnRef = useRef<HTMLButtonElement | null>(null);
  const peopleExpandBtnRef = useRef<HTMLButtonElement | null>(null);
  const viewRef = useRef({ activeTab, rightTab, onSelectMobileTab });
  viewRef.current = { activeTab, rightTab, onSelectMobileTab };

  useEffect(() => {
    setPeopleFolded(false);
  }, [room.id]);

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

  function handleSelectMobileTab(tab: MobileTab): void {
    if (tab === 'chat' || tab === 'questions') openPanel();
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
      openPanel();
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

  return (
    <div className="h-[calc(100dvh-var(--topbar-h)-64px)] md:h-[calc(100dvh-var(--topbar-h))] flex flex-col overflow-hidden bg-surface">
      <RoomHeader
        room={room}
        roomPhase={roomPhase}
        isLurking={isLurking}
        isHost={isHost}
        canControl={canControl}
        pomodoroState={pomodoroState}
        formattedPomodoroTime={formattedPomodoroTime}
        showPomodoroMenu={isActive && showPomodoroMenu}
        onPomodoroMenuOpenChange={onPomodoroMenuOpenChange}
        onStartPomodoro={onStartPomodoro}
        onTogglePomodoro={onTogglePomodoro}
        onCancelPomodoro={onCancelPomodoro}
        onSetPhase={onSetPhase}
        isMicOn={isMicOn}
        isCameraOn={isCameraOn}
        onToggleMic={onToggleMic}
        onToggleCamera={onToggleCamera}
        isClosingRoom={isClosingRoom}
        onCloseRoom={onCloseRoom}
        onLeaveRoom={onLeaveRoom}
        isStaff={isStaff}
        titleRef={roomTitleRef}
        onOpenInvite={(triggerEl) => {
          access.setActionError('');
          dialogOpenerRef.current = triggerEl ?? null;
          dialogFallbackRef.current = roomTitleRef.current;
          setDialog({ kind: 'invite' });
        }}
        onOpenManage={(triggerEl) => {
          access.setActionError('');
          dialogOpenerRef.current = triggerEl ?? null;
          dialogFallbackRef.current = roomTitleRef.current;
          setDialog({ kind: 'manage' });
        }}
      />

      {/* No live region: it stands there from the start of the visit. */}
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
        {/* Stays mounted through a drop, so that old entries are not read again. */}
        <div className="sr-only">
          {statusLog.map((entry) => (
            <p key={entry.id}>{entry.text}</p>
          ))}
        </div>
      </div>

      <MobileNav
        activeTab={activeTab}
        onSelectMobileTab={handleSelectMobileTab}
        questionOpenCount={openQuestionCount}
      />

      <div
        className={`flex-1 min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden ${
          peopleFolded
            ? focusFolded
              ? 'lg:grid-cols-[72px_minmax(0,1fr)_72px] xl:grid-cols-[88px_minmax(0,1fr)_88px]'
              : 'lg:grid-cols-[72px_minmax(0,1fr)_320px] xl:grid-cols-[88px_minmax(0,1fr)_344px]'
            : focusFolded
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
          isMicOn={isMicOn}
          isCameraOn={isCameraOn}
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
          className={`min-h-0 min-w-0 overflow-y-auto p-4 lg:p-6 space-y-4 ${activeTab === 'video' ? 'block' : 'hidden lg:block'}`}
        >
          {isOlderTab && (
            <p
              id="older-tab-line"
              className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-fg-muted flex items-center gap-3"
            >
              <MonitorSmartphone size={20} className="shrink-0" aria-hidden="true" />
              Sound, mic and camera work in your other tab.
            </p>
          )}
          {showGoalStrip && (
            <GoalStrip
              onSetGoals={handleOpenGoalForm}
              onDismiss={() => setDismissedSessionId(sessionId)}
            />
          )}
          <VideoGrid
            isLurking={isLurking}
            currentUser={currentUser}
            bindLocalVideo={bindLocalVideo}
            hasLocalStream={hasLocalStream}
            isCameraOn={isCameraOn}
            isMicOn={isMicOn}
            myPresence={myPresence ?? resolveStudyPresence({ status: myStatus })}
            participants={participants}
            connectedCount={connectedCount}
            roomPhase={roomPhase}
            pomodoroState={pomodoroState}
            formattedPomodoroTime={formattedPomodoroTime}
          />
        </section>

        {/* Folded with classes only: unmounting would lose the drafts. */}
        <div
          ref={panelRef}
          id="room-side-panel"
          className={`bg-surface-1 lg:border-l border-line flex-col min-h-0 min-w-0 overflow-hidden ${
            activeTab === 'chat' || activeTab === 'questions' ? 'flex' : 'hidden'
          } ${focusFolded ? 'lg:hidden' : 'lg:flex'}`}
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
                <TabsTrigger value="chat">Chat</TabsTrigger>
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
                isVisible={rightTab === 'chat'}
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

        {focusFolded && (
          <SideRail
            openQuestionCount={openQuestionCount}
            panelId="room-side-panel"
            onOpen={handleOpenFromRail}
            buttonRef={(tab, element) => {
              railRefs.current[tab] = element;
            }}
          />
        )}
      </div>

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
