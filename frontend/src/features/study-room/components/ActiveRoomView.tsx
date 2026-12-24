import React from 'react';
import type { AuthUser, Room } from '@nexus/contracts';
import type { useChat } from '../hooks/useChat';
import type { useLocalMedia } from '../hooks/useLocalMedia';
import type { usePomodoro } from '../hooks/usePomodoro';
import type { useRoomSocket } from '../hooks/useRoomSocket';
import type { MobileTab } from '../types';
import { QuizModal } from './QuizModal';
import { RoomHeader } from './RoomHeader';
import { ParticipantsSidebar } from './ParticipantsSidebar';
import { VideoGrid } from './VideoGrid';
import { ChatPanel } from './ChatPanel';
import { MobileNav } from './MobileNav';

export interface ActiveRoomViewProps {
  currentUser: AuthUser;
  room: Room;
  isHost: boolean;
  isLurking: boolean;
  activeTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab) => void;
  roomStatusMessage: string;
  isActive: boolean;
  showQuizModal: boolean;
  quizSubmitted: boolean;
  quizAnswers: Record<number, number>;
  onSelectQuizAnswer: (qi: number, oi: number) => void;
  onQuizSubmit: () => void;
  onQuizCancel: () => void;
  onQuizSkip: () => void;
  onLeaveRoom: () => void;
  roomSocket: ReturnType<typeof useRoomSocket>;
  pomodoro: ReturnType<typeof usePomodoro>;
  localMedia: ReturnType<typeof useLocalMedia>;
  chat: ReturnType<typeof useChat>;
}

export const ActiveRoomView: React.FC<ActiveRoomViewProps> = ({
  currentUser,
  room,
  isHost,
  isLurking,
  activeTab,
  onSelectMobileTab,
  roomStatusMessage,
  isActive,
  showQuizModal,
  quizSubmitted,
  quizAnswers,
  onSelectQuizAnswer,
  onQuizSubmit,
  onQuizCancel,
  onQuizSkip,
  onLeaveRoom,
  roomSocket,
  pomodoro,
  localMedia,
  chat,
}) => {
  const chatLocked = roomSocket.roomPhase === 'PROBLEM' && !isLurking;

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
        roomPhase={roomSocket.roomPhase}
        isLurking={isLurking}
        isHost={isHost}
        pomodoroState={pomodoro.pomodoroState}
        formattedPomodoroTime={pomodoro.formattedTime}
        showPomodoroMenu={isActive && pomodoro.showPomodoroMenu}
        onPomodoroMenuOpenChange={pomodoro.setShowPomodoroMenu}
        onStartPomodoro={pomodoro.handleStartPomodoro}
        onTogglePomodoro={pomodoro.handlePomodoroToggle}
        onCancelPomodoro={pomodoro.handlePomodoroCancel}
        onSetPhase={roomSocket.handleSetPhase}
        isMicOn={localMedia.isMicOn}
        isCameraOn={localMedia.isCameraOn}
        onToggleMic={localMedia.toggleMic}
        onToggleCamera={localMedia.toggleCamera}
        isClosingRoom={roomSocket.isClosingRoom}
        onCloseRoom={roomSocket.handleCloseRoom}
        onLeaveRoom={onLeaveRoom}
      />

      <MobileNav
        activeTab={activeTab}
        onSelectMobileTab={onSelectMobileTab}
      />

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[216px_minmax(0,1fr)_320px] xl:grid-cols-[240px_minmax(0,1fr)_344px] grid-rows-[minmax(0,1fr)] overflow-hidden">
        <ParticipantsSidebar
          currentUser={currentUser}
          participants={roomSocket.participants}
          isLurking={isLurking}
          isHost={isHost}
          myStatus={roomSocket.myStatus}
          onSetStatus={roomSocket.handleSetStatus}
          isMicOn={localMedia.isMicOn}
          isCameraOn={localMedia.isCameraOn}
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
            bindLocalVideo={localMedia.bindLocalVideo}
            hasLocalStream={Boolean(localMedia.localStreamRef.current)}
            isCameraOn={localMedia.isCameraOn}
            isMicOn={localMedia.isMicOn}
            roomStatusMessage={roomStatusMessage}
            participants={roomSocket.participants}
            roomPhase={roomSocket.roomPhase}
            pomodoroState={pomodoro.pomodoroState}
            formattedPomodoroTime={pomodoro.formattedTime}
          />
        </section>

        <ChatPanel
          isActive={isActive}
          activeTab={activeTab}
          chatLocked={chatLocked}
          messages={chat.messages}
          currentUserId={currentUser.id}
          reactions={chat.reactions}
          chatContext={chat.chatContext}
          chatInput={chat.chatInput}
          onChatContextChange={chat.setChatContext}
          onChatInputChange={chat.setChatInput}
          onSendMessage={chat.handleSendMessage}
          onReaction={chat.handleReaction}
          messagesEndRef={chat.messagesEndRef}
        />
      </div>
    </div>
  );
};
