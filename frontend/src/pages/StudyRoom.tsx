import React, { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createRoom } from '../services/roomService';
import {
  ActiveRoomView,
  initialCreateForm,
  JoinRoomView,
  StudyLobby,
  UnauthenticatedView,
  useLobby,
  useRoom,
  type MobileTab,
  type StudyRoomProps,
} from '../features/room';

const StudyRoom: React.FC<StudyRoomProps> = ({
  currentUser,
  onRequireLogin,
  isActive = true,
  urlRoomId = null,
  onBackToRooms,
}) => {
  const queryClient = useQueryClient();
  const roomCtx = useRoom();

  const [activeTab, setActiveTab] = useState<MobileTab>('video');
  const [chatInput, setChatInput] = useState('');
  const [chatContext, setChatContext] = useState('💬');
  const [showPomodoroMenu, setShowPomodoroMenu] = useState(false);

  const [showQuizModal, setShowQuizModal] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  const setErrorMessage = roomCtx.setErrorMessage;
  useEffect(() => {
    setErrorMessage('');
  }, [setErrorMessage, urlRoomId]);

  const lobbyState = useLobby({
    currentUser,
    onError: setErrorMessage,
    active: isActive && !roomCtx.room && !urlRoomId,
  });

  async function handleEnterRoom(targetRoomId: string, lurk = false): Promise<void> {
    if (!currentUser) {
      onRequireLogin?.();
      return;
    }
    setActiveTab('video');
    lobbyState.setLurkModeRoomId(null);
    await roomCtx.enterRoom(targetRoomId, lurk);
  }

  async function handleCreateRoom(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!lobbyState.createForm.title.trim()) {
      setErrorMessage('Please add a room title.');
      return;
    }
    lobbyState.setIsCreatingRoom(true);
    setErrorMessage('');
    try {
      const data = await createRoom(lobbyState.createForm);
      lobbyState.setCreateForm(initialCreateForm);
      await lobbyState.loadLobby();
      void queryClient.invalidateQueries({ queryKey: ['topics'] });
      await handleEnterRoom(data.room.id);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message ? error.message : 'Unable to create room.',
      );
    } finally {
      lobbyState.setIsCreatingRoom(false);
    }
  }

  async function handleSendMessage(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    const body = chatContext === '💬' ? trimmed : `${chatContext} ${trimmed}`;
    const ok = await roomCtx.sendMessage(body);
    if (ok) {
      setChatInput('');
    }
  }

  function handleLeaveRoom(): void {
    setQuizAnswers({});
    setQuizSubmitted(false);
    setShowQuizModal(true);
  }

  async function doActualLeave(): Promise<void> {
    setShowQuizModal(false);
    setChatInput('');
    await roomCtx.leaveCurrentRoom();
  }

  if (!currentUser) return <UnauthenticatedView onRequireLogin={onRequireLogin} />;
  if (!roomCtx.room && urlRoomId) {
    return (
      <JoinRoomView
        isJoining={roomCtx.isJoiningRoom === urlRoomId}
        errorMessage={roomCtx.errorMessage}
        onJoin={() => void handleEnterRoom(urlRoomId)}
        onBackToRooms={() => {
          roomCtx.cancelPendingJoin();
          setErrorMessage('');
          onBackToRooms?.();
        }}
      />
    );
  }
  if (!roomCtx.room) {
    return (
      <StudyLobby
        createForm={lobbyState.createForm}
        onCreateFormChange={lobbyState.setCreateForm}
        onCreateRoom={handleCreateRoom}
        isCreatingRoom={lobbyState.isCreatingRoom}
        roomStatusMessage={roomCtx.statusText}
        errorMessage={roomCtx.errorMessage}
        lastSession={lobbyState.lastSession}
        lobby={lobbyState.lobby}
        isLobbyLoading={lobbyState.isLobbyLoading}
        isJoiningRoom={roomCtx.isJoiningRoom}
        lurkModeRoomId={lobbyState.lurkModeRoomId}
        onLurkModeChange={lobbyState.setLurkModeRoomId}
        onReloadLobby={lobbyState.loadLobby}
        onEnterRoom={handleEnterRoom}
      />
    );
  }

  return (
    <ActiveRoomView
      currentUser={currentUser}
      room={roomCtx.room}
      connection={roomCtx.connection}
      isHost={roomCtx.isHost}
      canControl={roomCtx.canControl}
      isLurking={roomCtx.isLurking}
      activeTab={activeTab}
      onSelectMobileTab={setActiveTab}
      roomStatusMessage={roomCtx.statusText}
      isActive={isActive}
      roomPhase={roomCtx.phase}
      pomodoroState={roomCtx.timer}
      formattedPomodoroTime={roomCtx.formattedPomodoroTime}
      showPomodoroMenu={showPomodoroMenu}
      onPomodoroMenuOpenChange={setShowPomodoroMenu}
      onStartPomodoro={(cycleType, mins) => {
        setShowPomodoroMenu(false);
        void roomCtx.startPomodoro(cycleType, mins);
      }}
      onTogglePomodoro={() => void roomCtx.togglePomodoro()}
      onCancelPomodoro={() => void roomCtx.cancelPomodoro()}
      onSetPhase={(phase) => void roomCtx.setPhase(phase)}
      participants={roomCtx.participants}
      visibleCount={roomCtx.visibleCount}
      connectedCount={roomCtx.connectedCount}
      myStatus={roomCtx.myStatus}
      onSetStatus={(status) => void roomCtx.setStatus(status)}
      isMicOn={roomCtx.isMicOn}
      isCameraOn={roomCtx.isCameraOn}
      hasLocalStream={roomCtx.hasLocalStream}
      bindLocalVideo={roomCtx.bindLocalVideo}
      onToggleMic={roomCtx.toggleMic}
      onToggleCamera={roomCtx.toggleCamera}
      isClosingRoom={roomCtx.isClosingRoom}
      onCloseRoom={() => void roomCtx.closeRoom()}
      onLeaveRoom={handleLeaveRoom}
      messages={roomCtx.messages}
      chatContext={chatContext}
      chatInput={chatInput}
      onChatContextChange={setChatContext}
      onChatInputChange={setChatInput}
      onSendMessage={handleSendMessage}
      onReaction={(msgId, reaction) => void roomCtx.toggleReaction(msgId, reaction)}
      showQuizModal={showQuizModal}
      quizSubmitted={quizSubmitted}
      quizAnswers={quizAnswers}
      onSelectQuizAnswer={(qi, oi) => setQuizAnswers((prev) => ({ ...prev, [qi]: oi }))}
      onQuizSubmit={() => {
        setQuizSubmitted(true);
        setTimeout(() => void doActualLeave(), 1200);
      }}
      onQuizCancel={() => {
        if (!quizSubmitted) setShowQuizModal(false);
      }}
      onQuizSkip={() => void doActualLeave()}
    />
  );
};

export default StudyRoom;
