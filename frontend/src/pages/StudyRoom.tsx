import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createRoom, joinRoom, leaveRoom } from '../services/roomService';
import { disconnectSocket, getSocket } from '../lib/socket';
import type { ClientToServerEvents, Room } from '@nexus/contracts';
import type { TypedSocket } from '../lib/socket';
import { toast } from 'sonner';
import { initialCreateForm } from '../features/study-room/constants';
import { useLobby } from '../features/study-room/hooks/useLobby';
import { useLocalMedia } from '../features/study-room/hooks/useLocalMedia';
import { useWebRtc } from '../features/study-room/hooks/useWebRtc';
import { useChat } from '../features/study-room/hooks/useChat';
import { usePomodoro } from '../features/study-room/hooks/usePomodoro';
import { useRoomSocket } from '../features/study-room/hooks/useRoomSocket';
import { UnauthenticatedView } from '../features/study-room/components/UnauthenticatedView';
import { JoinRoomView } from '../features/study-room/components/JoinRoomView';
import { StudyLobby } from '../features/study-room/components/StudyLobby';
import { ActiveRoomView } from '../features/study-room/components/ActiveRoomView';
import { AchievementToast } from '../features/study-room/components/AchievementToast';
import type { MobileTab, StudyRoomProps } from '../features/study-room/types';

const StudyRoom: React.FC<StudyRoomProps> = ({
  currentUser,
  onRequireLogin,
  isActive = true,
  urlRoomId = null,
  onRoomChange,
  onBackToRooms,
}) => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<MobileTab>('video');
  const [isJoiningRoom, setIsJoiningRoom] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [roomStatusMessage, setRoomStatusMessage] = useState(
    'Choose a room from your history or create a fresh session.',
  );

  const [currentRoom, setCurrentRoom] = useState<Room | null>(null);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [isLurking, setIsLurking] = useState(false);
  const [socket, setSocket] = useState<TypedSocket | null>(null);

  const [showQuizModal, setShowQuizModal] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  const socketRef = useRef<TypedSocket | null>(null);
  const roomRef = useRef<Room | null>(null);
  const sessionRef = useRef<string | null>(null);

  useEffect(() => { roomRef.current = currentRoom; }, [currentRoom]);
  useEffect(() => { sessionRef.current = currentSessionId; }, [currentSessionId]);
  useEffect(() => { socketRef.current = socket; }, [socket]);
  useEffect(() => { setErrorMessage(''); }, [urlRoomId]);

  const isHost = Boolean(currentRoom && currentUser && currentRoom.hostUserId === currentUser.id);
  const roomId = currentRoom?.id ?? null;

  const lobbyState = useLobby({
    currentUser,
    onError: setErrorMessage,
    active: isActive && !currentRoom && !urlRoomId,
  });
  const localMedia = useLocalMedia({ socket, roomId, onError: setErrorMessage });
  const chat = useChat({ socket, roomId, sessionId: currentSessionId, currentUserId: currentUser?.id ?? null });
  const pomodoro = usePomodoro({ socket, roomId, sessionId: currentSessionId, onStatusMessage: setRoomStatusMessage });

  const attachStreamRef = useRef<(socketId: string, stream: MediaStream) => void>(() => {});
  const removeParticipantRef = useRef<(socketId: string) => void>(() => {});

  const webRtc = useWebRtc({
    socket,
    roomId,
    localStreamRef: localMedia.localStreamRef,
    onRemoteStream: (socketId, stream) => attachStreamRef.current(socketId, stream),
    onPeerDisconnected: (socketId) => removeParticipantRef.current(socketId),
  });

  const resetRoomUi = useCallback(() => {
    setSocket(null);
    setCurrentRoom(null);
    setCurrentSessionId(null);
    chat.resetChat();
    pomodoro.setPomodoroState(null);
  }, [chat, pomodoro]);

  const roomSocket = useRoomSocket({
    socket,
    roomId,
    isHost,
    onJoinedState: ({ pomodoroState: timer }) => {
      if (timer) pomodoro.setPomodoroState(timer);
    },
    onInitiateOffer: (targetSocketId) => webRtc.initiateOffer(targetSocketId),
    onPeerLeave: (socketId) => webRtc.closePeer(socketId),
    onRoomClosed: (message) => {
      webRtc.teardownPeers();
      localMedia.stopLocalStream();
      disconnectSocket();
      void queryClient.invalidateQueries({ queryKey: ['rooms'] });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      resetRoomUi();
      setIsLurking(false);
      setRoomStatusMessage(message);
      onRoomChange?.(null);
    },
    onStatusMessage: setRoomStatusMessage,
    onError: setErrorMessage,
  });

  attachStreamRef.current = roomSocket.attachParticipantStream;
  removeParticipantRef.current = (socketId) => {
    roomSocket.setParticipants((current) => current.filter((p) => p.socketId !== socketId));
  };

  useEffect(() => {
    return () => {
      roomSocket.teardown();
      webRtc.teardownPeers();
      localMedia.stopLocalStream();
      disconnectSocket();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function enterRoom(targetRoomId: string, lurk = false): Promise<void> {
    if (!currentUser) {
      onRequireLogin?.();
      return;
    }
    setIsJoiningRoom(targetRoomId);
    setErrorMessage('');

    try {
      const data = await joinRoom(targetRoomId);
      roomSocket.teardown();
      webRtc.teardownPeers();

      const media = lurk
        ? { stream: null, isMicOn: false, isCameraOn: false }
        : await localMedia.prepareLocalMedia();

      const activeSocket = getSocket();
      socketRef.current = activeSocket;
      setSocket(activeSocket);
      setCurrentRoom(data.room);
      setCurrentSessionId(data.sessionId);

      chat.setMessages(data.messages || []);
      roomSocket.setParticipants([]);
      chat.setReactions({});
      roomSocket.setRoomPhase('PROBLEM');
      pomodoro.setPomodoroState(null);
      setIsLurking(lurk);
      setActiveTab('video');
      lobbyState.setLurkModeRoomId(null);

      // shortcut: socket.ts marks isScreenSharing required in mediaState while the contract/test omits it
      const mediaState = { isMicOn: media.isMicOn, isCameraOn: media.isCameraOn } as Parameters<
        ClientToServerEvents['room:join']
      >[0]['mediaState'];

      activeSocket.emit('room:join', {
        roomId: data.room.id,
        sessionId: data.sessionId,
        mediaState,
        lurk,
      });

      if (data.unlockedAchievement) {
        const unlocked = data.unlockedAchievement;
        toast.custom(() => <AchievementToast achievement={unlocked} />, {
          duration: 6000,
          dismissible: false,
        });
      }

      void queryClient.invalidateQueries({ queryKey: ['me'] });
      onRoomChange?.(data.room.id);
    } catch (error) {
      setErrorMessage(error instanceof Error && error.message ? error.message : 'Unable to join room.');
    } finally {
      setIsJoiningRoom(null);
    }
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
      await enterRoom(data.room.id);
    } catch (error) {
      setErrorMessage(error instanceof Error && error.message ? error.message : 'Unable to create room.');
    } finally {
      lobbyState.setIsCreatingRoom(false);
    }
  }

  function handleLeaveRoom(): void {
    setQuizAnswers({});
    setQuizSubmitted(false);
    setShowQuizModal(true);
  }

  async function doActualLeave(): Promise<void> {
    setShowQuizModal(false);
    const activeRoomId = roomRef.current?.id;
    const activeSessionId = sessionRef.current;

    try {
      if (socketRef.current && activeRoomId) {
        socketRef.current.emit('room:leave', { roomId: activeRoomId, sessionId: activeSessionId });
      }
      if (activeRoomId && activeSessionId && !isLurking) {
        await leaveRoom(activeRoomId, activeSessionId);
      }
    } catch {
      // ignore leave error on teardown
    }

    roomSocket.teardown();
    webRtc.teardownPeers();
    localMedia.stopLocalStream();
    disconnectSocket();
    void queryClient.invalidateQueries({ queryKey: ['rooms'] });
    void queryClient.invalidateQueries({ queryKey: ['me'] });
    resetRoomUi();
    setIsLurking(false);
    setRoomStatusMessage('You left the room. Pick up another session whenever you are ready.');
    onRoomChange?.(null);
  }

  if (!currentUser) return <UnauthenticatedView onRequireLogin={onRequireLogin} />;
  if (!currentRoom && urlRoomId) {
    return (
      <JoinRoomView
        isJoining={isJoiningRoom === urlRoomId}
        errorMessage={errorMessage}
        onJoin={() => void enterRoom(urlRoomId)}
        onBackToRooms={() => {
          setErrorMessage('');
          onBackToRooms?.();
        }}
      />
    );
  }
  if (!currentRoom) {
    return (
      <StudyLobby
        createForm={lobbyState.createForm}
        onCreateFormChange={lobbyState.setCreateForm}
        onCreateRoom={handleCreateRoom}
        isCreatingRoom={lobbyState.isCreatingRoom}
        roomStatusMessage={roomStatusMessage}
        errorMessage={errorMessage}
        lastSession={lobbyState.lastSession}
        lobby={lobbyState.lobby}
        isLobbyLoading={lobbyState.isLobbyLoading}
        isJoiningRoom={isJoiningRoom}
        lurkModeRoomId={lobbyState.lurkModeRoomId}
        onLurkModeChange={lobbyState.setLurkModeRoomId}
        onReloadLobby={lobbyState.loadLobby}
        onEnterRoom={enterRoom}
      />
    );
  }

  return (
    <ActiveRoomView
      currentUser={currentUser}
      room={currentRoom}
      isHost={isHost}
      isLurking={isLurking}
      activeTab={activeTab}
      onSelectMobileTab={setActiveTab}
      roomStatusMessage={roomStatusMessage}
      isActive={isActive}
      showQuizModal={showQuizModal}
      quizSubmitted={quizSubmitted}
      quizAnswers={quizAnswers}
      onSelectQuizAnswer={(qi, oi) => setQuizAnswers((prev) => ({ ...prev, [qi]: oi }))}
      onQuizSubmit={() => { setQuizSubmitted(true); setTimeout(() => void doActualLeave(), 1200); }}
      onQuizCancel={() => { if (!quizSubmitted) setShowQuizModal(false); }}
      onQuizSkip={() => void doActualLeave()}
      onLeaveRoom={handleLeaveRoom}
      roomSocket={roomSocket}
      pomodoro={pomodoro}
      localMedia={localMedia}
      chat={chat}
    />
  );
};

export default StudyRoom;
