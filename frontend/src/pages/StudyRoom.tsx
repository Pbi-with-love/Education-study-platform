import React, { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Page } from '../components/layout/Page';
import type { HttpError } from '../lib/http';
import { roomPreviewQueryOptions } from '../services/queries';
import { createRoom } from '../services/roomService';
import { getPreference } from '../lib/preferences';
import {
  ActiveRoomView,
  initialCreateForm,
  RoomPreview,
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
  const navigate = useNavigate();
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

  const previewQuery = useQuery({
    ...roomPreviewQueryOptions(urlRoomId ?? ''),
    enabled: Boolean(currentUser && urlRoomId && !roomCtx.room && isActive),
  });
  const previewData = urlRoomId ? previewQuery.data : undefined;
  const resolvedSlug = previewData?.preview?.slug;
  useEffect(() => {
    if (!urlRoomId || !resolvedSlug || resolvedSlug === urlRoomId) return;
    // Only while the address is still this room's.
    if (window.location.pathname !== `/rooms/${encodeURIComponent(urlRoomId)}`) return;
    queryClient.setQueryData(roomPreviewQueryOptions(resolvedSlug).queryKey, previewData);
    void navigate(`/rooms/${encodeURIComponent(resolvedSlug)}`, { replace: true });
  }, [navigate, previewData, queryClient, resolvedSlug, urlRoomId]);

  async function handleEnterRoom(
    targetRoomId: string,
    lurk = false,
    wishes?: { camera: boolean; microphone: boolean },
  ): Promise<void> {
    if (!currentUser) {
      onRequireLogin?.();
      return;
    }
    const rememberedWishes =
      wishes ??
      (lurk
        ? { camera: false, microphone: false }
        : {
            camera: getPreference('camera', false),
            microphone: getPreference('microphone', false),
          });
    setActiveTab('video');
    await roomCtx.enterRoom(targetRoomId, lurk, rememberedWishes);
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
        <RoomPreview
          data={previewData}
          dataUpdatedAt={previewQuery.dataUpdatedAt}
          failure={
            previewData || !previewQuery.isError
              ? null
              : (previewQuery.error as HttpError).status === 404
                ? 'not-found'
                : 'failed'
          }
          isJoining={roomCtx.isJoiningRoom !== null}
          errorMessage={roomCtx.errorMessage}
          onRetry={() => void previewQuery.refetch()}
          onJoin={(roomId, camera, microphone) =>
            void handleEnterRoom(roomId, false, { camera, microphone })
          }
          onWatch={(roomId) => void handleEnterRoom(roomId, true)}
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
          onReloadLobby={lobbyState.loadLobby}
          onEnterRoom={handleEnterRoom}
          onViewRoom={(room) =>
            navigate(`/rooms/${encodeURIComponent(room.slug || room.id)}`, { replace: true })
          }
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
