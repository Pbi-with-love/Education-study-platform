import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import type { CreateRoomPayload } from '@nexus/contracts';
import { Page } from '../components/layout/Page';
import { errorText } from '../lib/errors';
import type { HttpError } from '../lib/http';
import { roomPreviewQueryOptions } from '../services/queries';
import { createRoom } from '../services/roomService';
import { enterRoomAsAdmin } from '../services/moderationService';
import {
  ActiveRoomView,
  initialCreateRoom,
  isLoggedVisit,
  mayAskForEntry,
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
  const location = useLocation();
  const navigate = useNavigate();
  const roomCtx = useRoom();
  const rawInvite = new URLSearchParams(location.search).get('invite');
  const inviteCode = rawInvite ? rawInvite.slice(0, 64) : undefined;

  const [activeTab, setActiveTab] = useState<MobileTab>('video');
  const [chatInput, setChatInput] = useState('');
  const [chatContext, setChatContext] = useState('💬');
  const [showPomodoroMenu, setShowPomodoroMenu] = useState(false);
  const [autoOpenInvite, setAutoOpenInvite] = useState(false);
  const [createError, setCreateError] = useState('');
  const [isAdminEntering, setIsAdminEntering] = useState(false);
  const creatingRoomRef = useRef(false);
  const adminEntryGenRef = useRef(0);
  const adminEntryInFlightRef = useRef(false);

  // A stay opens in the view the learner entered from, decided the first time the room page shows.
  const [stageView, setStageView] = useState<'2d' | '3d'>('2d');
  const stageStayRef = useRef<string | null>(null);
  const stayRoomId = roomCtx.room?.id ?? null;
  const fromHall = (location.state as { view?: string } | null)?.view === 'hall';
  useLayoutEffect(() => {
    if (!stayRoomId) {
      stageStayRef.current = null;
    } else if (isActive && stageStayRef.current !== stayRoomId) {
      stageStayRef.current = stayRoomId;
      setStageView(fromHall ? '3d' : '2d');
    }
  }, [fromHall, isActive, stayRoomId]);

  const setErrorMessage = roomCtx.setErrorMessage;
  const cancelPendingJoin = roomCtx.cancelPendingJoin;
  useEffect(() => {
    setErrorMessage('');
    setCreateError('');
  }, [setErrorMessage, urlRoomId]);

  useEffect(() => {
    if (!isActive) {
      adminEntryGenRef.current += 1;
      adminEntryInFlightRef.current = false;
      setIsAdminEntering(false);
      cancelPendingJoin();
    }
    return () => {
      adminEntryGenRef.current += 1;
      adminEntryInFlightRef.current = false;
      setIsAdminEntering(false);
      cancelPendingJoin();
    };
  }, [cancelPendingJoin, isActive, urlRoomId]);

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
    ...roomPreviewQueryOptions(urlRoomId ?? '', inviteCode),
    enabled: Boolean(currentUser && urlRoomId && !roomCtx.room && isActive),
  });
  const previewData = urlRoomId ? previewQuery.data : undefined;
  const resolvedSlug = previewData?.preview?.slug;
  useEffect(() => {
    if (!urlRoomId || !resolvedSlug || resolvedSlug === urlRoomId) return;
    // Only while the address is still this room's.
    if (window.location.pathname !== `/rooms/${encodeURIComponent(urlRoomId)}`) return;
    queryClient.setQueryData(
      roomPreviewQueryOptions(resolvedSlug, inviteCode).queryKey,
      previewData,
    );
    const search = inviteCode ? `?invite=${encodeURIComponent(inviteCode)}` : '';
    void navigate(`/rooms/${encodeURIComponent(resolvedSlug)}${search}`, { replace: true });
  }, [inviteCode, navigate, previewData, queryClient, resolvedSlug, urlRoomId]);

  async function handleEnterRoom(
    targetRoomId: string,
    lurk = false,
    wishes?: { camera: boolean; microphone: boolean },
    code?: string,
    loggedVisit = false,
  ): Promise<void> {
    if (!currentUser) {
      onRequireLogin?.();
      return;
    }
    setActiveTab('video');
    const entered = await roomCtx.enterRoom(targetRoomId, lurk, wishes, code, loggedVisit);
    if (!entered) {
      setAutoOpenInvite(false);
    }
  }

  // Here and not in the dialog: the 5 s preview may take the button away while this runs.
  async function handleAdminEntry(roomId: string, reason: string): Promise<string | null> {
    if (adminEntryInFlightRef.current) return null;
    adminEntryInFlightRef.current = true;
    setIsAdminEntering(true);
    const myGen = ++adminEntryGenRef.current;
    try {
      await enterRoomAsAdmin(roomId, reason);
    } catch (error) {
      if (adminEntryGenRef.current === myGen) {
        adminEntryInFlightRef.current = false;
        setIsAdminEntering(false);
      }
      return errorText(error);
    }
    if (adminEntryGenRef.current !== myGen) {
      return null;
    }
    void handleEnterRoom(roomId, true, undefined, inviteCode, true).finally(() => {
      if (adminEntryGenRef.current === myGen) {
        adminEntryInFlightRef.current = false;
        setIsAdminEntering(false);
      }
    });
    return null;
  }

  async function handleCreateRoom(payload: CreateRoomPayload): Promise<void> {
    if (creatingRoomRef.current) return;
    creatingRoomRef.current = true;
    lobbyState.setIsCreatingRoom(true);
    setCreateError('');
    setErrorMessage('');
    try {
      const data = await createRoom(payload);
      lobbyState.setCreateForm(initialCreateRoom);
      await lobbyState.loadLobby();
      void queryClient.invalidateQueries({ queryKey: ['topics'] });
      if (data.room.visibility !== 'public') {
        setAutoOpenInvite(true);
      }
      await handleEnterRoom(data.room.id);
    } catch (error) {
      setAutoOpenInvite(false);
      setCreateError(errorText(error));
    } finally {
      creatingRoomRef.current = false;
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
    const loggedVisit = isLoggedVisit(currentUser.role, previewData);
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
          isJoining={roomCtx.isJoiningRoom !== null || isAdminEntering}
          errorMessage={roomCtx.errorMessage}
          onRetry={() => void previewQuery.refetch()}
          onCancelEntry={roomCtx.isJoiningRoom ? cancelPendingJoin : undefined}
          onJoin={(roomId, camera, microphone) =>
            void handleEnterRoom(roomId, false, { camera, microphone }, inviteCode)
          }
          onWatch={(roomId) =>
            void handleEnterRoom(roomId, true, undefined, inviteCode, loggedVisit)
          }
          isLoggedVisit={loggedVisit}
          onAdminEnter={
            previewData && mayAskForEntry(currentUser.role, previewData)
              ? (reason) => handleAdminEntry(previewData.roomId, reason)
              : undefined
          }
          onBackToRooms={() => {
            adminEntryGenRef.current += 1;
            adminEntryInFlightRef.current = false;
            setIsAdminEntering(false);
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
          topics={lobbyState.topics}
          isCreatingRoom={lobbyState.isCreatingRoom}
          roomStatusMessage={roomCtx.statusText}
          errorMessage={roomCtx.errorMessage}
          createError={createError}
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
      myPresence={roomCtx.myPresence}
      isUpdatingPresence={roomCtx.isUpdatingPresence}
      presenceError={roomCtx.presenceError}
      onClearPresenceError={roomCtx.clearPresenceError}
      onSetStatus={(status) => void roomCtx.setStatus(status)}
      onUpdatePresence={roomCtx.setStudyPresence}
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
      stageView={stageView}
      onStageViewChange={setStageView}
      autoOpenInvite={autoOpenInvite}
      onConsumeAutoOpenInvite={() => setAutoOpenInvite(false)}
    />
  );
};

export default StudyRoom;
