import React, { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Page } from '../components/layout/Page';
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

  const setErrorMessage = roomCtx.setErrorMessage;
  useEffect(() => {
    setErrorMessage('');
  }, [setErrorMessage, urlRoomId]);

  useEffect(() => {
    if (!roomCtx.room) {
      setChatInput('');
      setChatContext('💬');
      setShowPomodoroMenu(false);
    }
  }, [roomCtx.room]);

  const lobbyState = useLobby({
    currentUser,
    onError: setErrorMessage,
    active: isActive && !roomCtx.room && !urlRoomId && !roomCtx.isLeaving,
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

  function handleSendMessage(event: FormEvent): void {
    event.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    const body = chatContext === '💬' ? trimmed : `${chatContext} ${trimmed}`;
    if (roomCtx.sendMessage(body)) {
      setChatInput('');
    }
  }

  function handleLeaveRoom(): void {
    setChatInput('');
    void roomCtx.leaveCurrentRoom();
  }

  if (!currentUser) {
    return (
      <Page className="pt-12 md:pt-16">
        <UnauthenticatedView onRequireLogin={onRequireLogin} />
      </Page>
    );
  }
  if (!roomCtx.room && urlRoomId) {
    return (
      <Page className="pt-12 md:pt-16">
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
      </Page>
    );
  }
  if (!roomCtx.room) {
    return (
      <Page>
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
      </Page>
    );
  }

  return (
    <ActiveRoomView
      currentUser={currentUser}
      room={roomCtx.room}
      sessionId={roomCtx.sessionId}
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
      goalsByUserId={roomCtx.goalsByUserId}
      seenNames={roomCtx.seenNames}
      onSetGoals={roomCtx.setGoals}
      onToggleGoal={roomCtx.toggleGoal}
      questions={roomCtx.questions}
      askedIds={roomCtx.askedIds}
      votedIds={roomCtx.votedIds}
      onAskQuestion={roomCtx.askQuestion}
      onVoteQuestion={roomCtx.voteQuestion}
      onAcceptAnswer={roomCtx.acceptAnswer}
      onSendAnswer={(questionId, body) => roomCtx.sendMessage(body, questionId)}
      messages={roomCtx.messages}
      outbox={roomCtx.outbox}
      chatLocked={roomCtx.chatLocked}
      chatContext={chatContext}
      chatInput={chatInput}
      onChatContextChange={setChatContext}
      onChatInputChange={setChatInput}
      onSendMessage={handleSendMessage}
      onReaction={(msgId, reaction) => void roomCtx.toggleReaction(msgId, reaction)}
      onRetryMessage={roomCtx.retryMessage}
      onDeleteMessage={roomCtx.deleteOutboxMessage}
    />
  );
};

export default StudyRoom;
