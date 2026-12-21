import React from 'react';
import type { AuthUser, Room, UnlockedAchievement } from '../../../types/api';
import type { useChat } from '../hooks/useChat';
import type { useLocalMedia } from '../hooks/useLocalMedia';
import type { usePomodoro } from '../hooks/usePomodoro';
import type { useRoomSocket } from '../hooks/useRoomSocket';
import type { MobileTab } from '../types';
import { AchievementToast } from './AchievementToast';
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
  achievementToast: UnlockedAchievement | null;
  showQuizModal: boolean;
  quizSubmitted: boolean;
  quizAnswers: Record<number, number>;
  onSelectQuizAnswer: (qi: number, oi: number) => void;
  onQuizSubmit: () => void;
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
  achievementToast,
  showQuizModal,
  quizSubmitted,
  quizAnswers,
  onSelectQuizAnswer,
  onQuizSubmit,
  onQuizSkip,
  onLeaveRoom,
  roomSocket,
  pomodoro,
  localMedia,
  chat,
}) => {
  const chatLocked = roomSocket.roomPhase === 'PROBLEM' && !isLurking;

  return (
    <div className="h-[calc(100vh-80px)] flex flex-col overflow-hidden pb-32 md:pb-0">
      <AchievementToast achievement={achievementToast} />
      <QuizModal
        open={showQuizModal}
        quizSubmitted={quizSubmitted}
        quizAnswers={quizAnswers}
        onSelectAnswer={onSelectQuizAnswer}
        onSubmit={onQuizSubmit}
        onSkip={onQuizSkip}
      />

      <RoomHeader
        room={room}
        roomPhase={roomSocket.roomPhase}
        isLurking={isLurking}
        isHost={isHost}
        pomodoroState={pomodoro.pomodoroState}
        formattedPomodoroTime={pomodoro.formattedTime}
        showPomodoroMenu={pomodoro.showPomodoroMenu}
        onTogglePomodoroMenu={() => pomodoro.setShowPomodoroMenu((v) => !v)}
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

      <div className="flex-1 overflow-y-auto grid md:grid-cols-[260px_1fr_360px]">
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
          className={`overflow-y-auto min-w-0 p-4 md:p-6 space-y-4 ${activeTab === 'video' ? 'block' : 'hidden md:block'}`}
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

      <MobileNav
        activeTab={activeTab}
        onSelectMobileTab={onSelectMobileTab}
      />
    </div>
  );
};
