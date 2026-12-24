import React from 'react';
import type { FormEvent } from 'react';
import { WifiOff } from 'lucide-react';
import type {
  AuthUser,
  ParticipantStatus,
  PomodoroCycleType,
  PomodoroState,
  ReactionType,
  Room,
  RoomPhase,
} from '@nexus/contracts';
import { ROOM_MESSAGES } from '../state/messages';
import type { ConnectionState, RoomMessage } from '../state/roomReducer';
import type { MobileTab, RoomParticipant } from '../types';
import { QuizModal } from './QuizModal';
import { RoomHeader } from './RoomHeader';
import { ParticipantsSidebar } from './ParticipantsSidebar';
import { VideoGrid } from './VideoGrid';
import { ChatPanel } from './ChatPanel';
import { MobileNav } from './MobileNav';

export interface ActiveRoomViewProps {
  currentUser: AuthUser;
  room: Room;
  connection: ConnectionState;
  isHost: boolean;
  canControl: boolean;
  isLurking: boolean;
  activeTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab) => void;
  roomStatusMessage: string;
  isActive: boolean;
  roomPhase: RoomPhase;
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
  onSetStatus: (status: ParticipantStatus) => void;
  isMicOn: boolean;
  isCameraOn: boolean;
  hasLocalStream: boolean;
  bindLocalVideo: (el: HTMLVideoElement | null) => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  isClosingRoom: boolean;
  onCloseRoom: () => void;
  onLeaveRoom: () => void;
  messages: RoomMessage[];
  chatContext: string;
  chatInput: string;
  onChatContextChange: (emoji: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (event: FormEvent) => void;
  onReaction: (messageId: string, reaction: ReactionType) => void;
  showQuizModal: boolean;
  quizSubmitted: boolean;
  quizAnswers: Record<number, number>;
  onSelectQuizAnswer: (qi: number, oi: number) => void;
  onQuizSubmit: () => void;
  onQuizCancel: () => void;
  onQuizSkip: () => void;
}

export const ActiveRoomView: React.FC<ActiveRoomViewProps> = ({
  currentUser,
  room,
  connection,
  isHost,
  canControl,
  isLurking,
  activeTab,
  onSelectMobileTab,
  roomStatusMessage,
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
  onSetStatus,
  isMicOn,
  isCameraOn,
  hasLocalStream,
  bindLocalVideo,
  onToggleMic,
  onToggleCamera,
  isClosingRoom,
  onCloseRoom,
  onLeaveRoom,
  messages,
  chatContext,
  chatInput,
  onChatContextChange,
  onChatInputChange,
  onSendMessage,
  onReaction,
  showQuizModal,
  quizSubmitted,
  quizAnswers,
  onSelectQuizAnswer,
  onQuizSubmit,
  onQuizCancel,
  onQuizSkip,
}) => {
  const chatLocked = roomPhase === 'PROBLEM' && !isLurking;
  const isReconnecting = connection === 'reconnecting';

  return (
    <div className="h-[calc(100dvh-var(--topbar-h)-64px)] md:h-[calc(100dvh-var(--topbar-h))] flex flex-col overflow-hidden bg-surface">
      <QuizModal
        open={isActive && showQuizModal}
        quizSubmitted={quizSubmitted}
        quizAnswers={quizAnswers}
        onSelectAnswer={onSelectQuizAnswer}
        onSubmit={onQuizSubmit}
        onCancel={onQuizCancel}
        onSkip={onQuizSkip}
      />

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
      />

      <div
        role="status"
        aria-live="polite"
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
      </div>

      <MobileNav activeTab={activeTab} onSelectMobileTab={onSelectMobileTab} />

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[216px_minmax(0,1fr)_320px] xl:grid-cols-[240px_minmax(0,1fr)_344px] grid-rows-[minmax(0,1fr)] overflow-hidden">
        <ParticipantsSidebar
          currentUser={currentUser}
          participants={participants}
          visibleCount={visibleCount}
          isLurking={isLurking}
          isHost={isHost}
          myStatus={myStatus}
          onSetStatus={onSetStatus}
          isMicOn={isMicOn}
          isCameraOn={isCameraOn}
          activeTab={activeTab}
        />

        <section
          tabIndex={0}
          aria-label="Room video and insights"
          className={`min-h-0 min-w-0 overflow-y-auto p-4 lg:p-6 space-y-4 ${activeTab === 'video' ? 'block' : 'hidden lg:block'}`}
        >
          <VideoGrid
            isLurking={isLurking}
            currentUser={currentUser}
            bindLocalVideo={bindLocalVideo}
            hasLocalStream={hasLocalStream}
            isCameraOn={isCameraOn}
            isMicOn={isMicOn}
            roomStatusMessage={roomStatusMessage}
            participants={participants}
            connectedCount={connectedCount}
            roomPhase={roomPhase}
            pomodoroState={pomodoroState}
            formattedPomodoroTime={formattedPomodoroTime}
          />
        </section>

        <ChatPanel
          isActive={isActive}
          activeTab={activeTab}
          chatLocked={chatLocked}
          messages={messages}
          currentUserId={currentUser.id}
          chatContext={chatContext}
          chatInput={chatInput}
          onChatContextChange={onChatContextChange}
          onChatInputChange={onChatInputChange}
          onSendMessage={onSendMessage}
          onReaction={onReaction}
        />
      </div>
    </div>
  );
};
