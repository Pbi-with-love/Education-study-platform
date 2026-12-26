import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type {
  AuthUser,
  ErrorCode,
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
import { getAccessToken, refreshSession, reportSuspension } from '../../../lib/http';
import { disconnectSocket, getSocket, type TypedSocket } from '../../../lib/socket';
import { getGroup, groupsQueryOptions } from '../../../services/groupService';
import { invalidateNoteLists } from '../../../services/noteService';
import { getMessages, joinRoom, leaveRoom } from '../../../services/roomService';
import { idsIn, type MentionCandidate } from '../../chat';
import { VIEWERS_SEE_VIDEO } from '../constants';
import { useLocalMedia } from '../media/useLocalMedia';
import { useWebRtc } from '../media/useWebRtc';
import type { RoomParticipant, StudyPresence } from '../types';
import type { StayEndCause } from './afterStay';
import { CAMERA_LIMIT_TEXT, canTurnCameraOn } from './entry';
import { resolveStudyPresence, toLegacyStatus, validateActivity } from './presence';
import { useFocusMode } from './useFocusMode';
import { errorText } from '../../../lib/errors';
import {
  ackErrorText,
  getGoalErrorMessage,
  getQuestionErrorMessage,
  ROOM_MESSAGES,
} from './messages';
import {
  createRoomConnection,
  extractChatMessage,
  mapChatSendFailure,
  type RoomConnection,
} from './roomConnection';
import type { Role } from './moderation';
import {
  formatCountdown,
  initialRoomState,
  isNewSessionReturn,
  roomReducer,
  selectCanControl,
  selectChatLocked,
  selectConnectedCount,
  selectIsHost,
  selectIsOlderTab,
  selectMe,
  selectMyRole,
  selectOthers,
  selectVisibleCount,
  type ConnectionState,
  type OlderState,
  type OutboxMessage,
  type RoomMessage,
} from './roomReducer';

export type CommandResult = { ok: true } | { ok: false; code?: ErrorCode; message: string };

interface RoomContextValue {
  room: Room | null;
  groupId: string | null;
  roomGroup: { id: string; name: string } | null;
  sessionId: string | null;
  connection: ConnectionState;
  isLurking: boolean;
  isAdminVisit: boolean;
  phase: RoomPhase | null;
  timer: PomodoroState | null;
  formattedPomodoroTime: string;
  participants: RoomParticipant[];
  mentionCandidates: MentionCandidate[];
  visibleCount: number;
  connectedCount: number;
  goalsByUserId: Record<string, Goal[]>;
  seenNames: Record<string, string>;
  questions: Question[];
  askedIds: string[];
  votedIds: string[];
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  hasOlder: boolean;
  reachedStart: boolean;
  older: OlderState;
  missedSince: string | null;
  lastOlderAddedCount: number | null;
  chatLocked: boolean;
  myStatus: ParticipantStatus;
  myPresence: StudyPresence;
  isUpdatingPresence: boolean;
  presenceError: string;
  clearPresenceError: () => void;
  myRole: Role;
  isHost: boolean;
  canControl: boolean;
  statusText: string;
  statusLog: { id: number; text: string }[];
  viewerCount: number;
  isOlderTab: boolean;
  focusEnabled: boolean;
  setFocusEnabled: (enabled: boolean) => void;
  focusFolded: boolean;
  focusHolding: boolean;
  openPanel: () => void;
  errorMessage: string;
  setErrorMessage: (message: string) => void;
  isJoiningRoom: string | null;
  isLeaving: boolean;
  isClosingRoom: boolean;
  isMicOn: boolean;
  isCameraOn: boolean;
  hasLocalStream: boolean;
  bindLocalVideo: (el: HTMLVideoElement | null) => void;
  toggleMic: () => void;
  toggleCamera: () => void;
  enterRoom: (
    targetRoomId: string,
    lurk?: boolean,
    wishes?: { camera: boolean; microphone: boolean },
    inviteCode?: string,
    isLoggedVisit?: boolean,
    options?: { isAdminVisit?: boolean },
  ) => Promise<boolean>;
  /** Watching that an admin's logged entry allows. */
  isLoggedVisit: boolean;
  cancelPendingJoin: () => void;
  leaveCurrentRoom: () => Promise<void>;
  setAccountClosing: (closing: boolean) => void;
  sendMessage: (body: string, questionId?: string | null) => boolean;
  retryMessage: (clientMessageId: string) => void;
  deleteOutboxMessage: (clientMessageId: string) => void;
  loadOlderMessages: () => Promise<void>;
  toggleReaction: (messageId: string, reaction: ReactionType) => Promise<void>;
  setGoals: (goals: GoalInput[]) => Promise<CommandResult>;
  toggleGoal: (goalId: string, done: boolean) => Promise<void>;
  askQuestion: (body: string, isAnonymous: boolean) => Promise<CommandResult>;
  voteQuestion: (questionId: string, vote: boolean) => Promise<void>;
  acceptAnswer: (questionId: string, messageId: string) => Promise<void>;
  deleteMessage: (messageId: string) => Promise<CommandResult>;
  deleteQuestion: (questionId: string) => Promise<CommandResult>;
  setPhase: (phase: RoomPhase) => Promise<void>;
  setStatus: (status: ParticipantStatus) => Promise<void>;
  setStudyPresence: (presence: StudyPresence) => Promise<CommandResult>;
  startPomodoro: (cycleType: PomodoroCycleType, durationMinutes: number) => Promise<void>;
  togglePomodoro: () => Promise<void>;
  cancelPomodoro: () => Promise<void>;
  closeRoom: () => Promise<void>;
}

const RoomContext = createContext<RoomContextValue | null>(null);

interface RoomProviderProps {
  currentUser: AuthUser | null;
  onSessionLost?: (roomId: string, message: string, inviteCode?: string) => void;
  onStayEnded?: (info: {
    sessionId: string | null;
    cause: StayEndCause;
    isLurking: boolean;
    message?: string;
    beforeEntry?: boolean;
  }) => void;
  children: React.ReactNode;
}

function isOnRoomsPath(): boolean {
  if (typeof window === 'undefined') return true;
  const p = window.location.pathname;
  return p === '/rooms' || p.startsWith('/rooms/');
}

const OLDER_TIMEOUT_MS = 10_000;
const ignore = () => {};

export const RoomProvider: React.FC<RoomProviderProps> = ({
  currentUser,
  onSessionLost,
  onStayEnded,
  children,
}) => {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(roomReducer, initialRoomState);
  const [errorMessage, setErrorMessage] = useState('');
  const [isJoiningRoom, setIsJoiningRoom] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isClosingRoom, setIsClosingRoom] = useState(false);
  const [isUpdatingPresence, setIsUpdatingPresence] = useState(false);
  const [presenceError, setPresenceError] = useState('');
  const [activeSocket, setActiveSocket] = useState<TypedSocket | null>(null);
  const [snapshotRebuild, setSnapshotRebuild] = useState<{
    seq: number;
    targets: string[];
  } | null>(null);
  const [streamsBySocketId, setStreamsBySocketId] = useState<Record<string, MediaStream>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const stateRef = useRef(state);
  stateRef.current = state;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const onSessionLostRef = useRef(onSessionLost);
  onSessionLostRef.current = onSessionLost;
  const onStayEndedRef = useRef(onStayEnded);
  onStayEndedRef.current = onStayEnded;

  const connectionRef = useRef<RoomConnection | null>(null);
  const joinAttemptIdRef = useRef(0);
  const entryWishesRef = useRef<{ camera: boolean; microphone: boolean }>({
    camera: false,
    microphone: false,
  });
  const entryMediaRequestedRef = useRef(false);
  const leavePromiseRef = useRef<Promise<void> | null>(null);
  const prevUserIdRef = useRef<string | null>(currentUser?.id ?? null);
  const snapshotRebuildSeqRef = useRef(0);
  const lastRebuiltSeqRef = useRef(0);
  const retryingIdsRef = useRef<Set<string>>(new Set());
  const olderFetchRef = useRef<{ abort: AbortController; timer: ReturnType<typeof setTimeout> } | null>(
    null,
  );
  const stayGenRef = useRef(0);
  const stayInviteCodeRef = useRef<string | undefined>(undefined);
  const presenceInFlightRef = useRef(false);

  const localMedia = useLocalMedia({
    canUseCamera: () =>
      canTurnCameraOn(selectOthers(stateRef.current), currentUserRef.current?.id ?? ''),
    onError: (message) => {
      setErrorMessage(message);
      toast(message);
    },
    onMediaChange: ({ isMicOn, isCameraOn }) => {
      const conn = connectionRef.current;
      const roomId = stateRef.current.room?.id;
      if (conn?.isLive() && roomId && !stateRef.current.isLurking) {
        void conn.send('participant:media', { roomId, isMicOn, isCameraOn });
      }
      const stream = localMedia.localStreamRef.current;
      webRtcRef.current?.replaceLocalTrack(
        'audio',
        isMicOn ? stream?.getAudioTracks()[0] ?? null : null,
      );
      webRtcRef.current?.replaceLocalTrack(
        'video',
        isCameraOn ? stream?.getVideoTracks()[0] ?? null : null,
      );
    },
  });

  const handleRemoteStream = useCallback((socketId: string, stream: MediaStream) => {
    setStreamsBySocketId((prev) => ({ ...prev, [socketId]: stream }));
  }, []);

  const handlePeerDisconnected = useCallback((socketId: string) => {
    setStreamsBySocketId((prev) => {
      if (!(socketId in prev)) return prev;
      const next = { ...prev };
      delete next[socketId];
      return next;
    });
  }, []);

  const others = useMemo(() => selectOthers(state), [state]);
  const me = useMemo(() => selectMe(state), [state]);
  const myRole = useMemo(() => selectMyRole(state), [state]);
  const isHost = useMemo(() => selectIsHost(state), [state]);
  const canControl = useMemo(() => selectCanControl(state), [state]);
  const chatLocked = useMemo(() => selectChatLocked(state), [state]);
  const visibleCount = useMemo(() => selectVisibleCount(state), [state]);
  const connectedCount = useMemo(() => selectConnectedCount(state), [state]);
  const myStatus: ParticipantStatus = me?.status ?? 'reading';
  const myPresence = useMemo(() => resolveStudyPresence(me), [me]);
  const isOlderTab = useMemo(() => selectIsOlderTab(state), [state]);

  const webRtc = useWebRtc({
    socket: activeSocket,
    roomId: state.room?.id ?? null,
    localStreamRef: localMedia.localStreamRef,
    onRemoteStream: handleRemoteStream,
    onPeerDisconnected: handlePeerDisconnected,
    participants: others,
    myUserId: state.isLurking ? null : currentUser?.id ?? null,
    isLive: state.connection === 'live',
    isLurking: state.isLurking,
  });

  const webRtcRef = useRef(webRtc);
  webRtcRef.current = webRtc;
  const localMediaRef = useRef(localMedia);
  localMediaRef.current = localMedia;

  const announce = useCallback((text: string) => dispatch({ type: 'ANNOUNCE', text }), []);
  const focus = useFocusMode({
    roomId: state.room?.id ?? null,
    isLive: state.connection === 'live',
    timer: state.timer,
    isLurking: state.isLurking,
    isMicOn: localMedia.isMicOn,
    muteMic: localMedia.muteMic,
    announce,
  });

  // A newer tab took over: stop the devices here and say so to the others.
  useEffect(() => {
    if (!isOlderTab) return;
    const media = localMediaRef.current;
    const { isMicOn, isCameraOn } = media.mediaStateRef.current;
    media.stopLocalStream();
    webRtcRef.current.replaceLocalTrack('audio', null);
    webRtcRef.current.replaceLocalTrack('video', null);
    const roomId = stateRef.current.room?.id;
    if ((isMicOn || isCameraOn) && roomId) {
      void connectionRef.current?.send('participant:media', {
        roomId,
        isMicOn: false,
        isCameraOn: false,
      });
    }
  }, [isOlderTab]);

  // Countdown tick while running
  useEffect(() => {
    if (!state.timer || state.timer.status !== 'running') return;
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [state.timer]);

  const abortOlderFetch = useCallback((bumpStayGen = false) => {
    if (bumpStayGen) {
      stayGenRef.current += 1;
    }
    if (olderFetchRef.current) {
      clearTimeout(olderFetchRef.current.timer);
      olderFetchRef.current.abort.abort();
      olderFetchRef.current = null;
    }
  }, []);

  const [isLoggedVisit, setIsLoggedVisit] = useState(false);

  const cleanupStay = useCallback(() => {
    abortOlderFetch(true);
    if (connectionRef.current) {
      connectionRef.current.stop();
      connectionRef.current = null;
    }
    setActiveSocket(null);
    setSnapshotRebuild(null);
    lastRebuiltSeqRef.current = 0;
    retryingIdsRef.current.clear();
    webRtcRef.current.teardownPeers();
    localMediaRef.current.stopLocalStream();
    setStreamsBySocketId({});
    setIsClosingRoom(false);
    presenceInFlightRef.current = false;
    setIsUpdatingPresence(false);
    setPresenceError('');
    stayInviteCodeRef.current = undefined;
    setIsLoggedVisit(false);
  }, [abortOlderFetch]);

  // End stay when currentUser changes or logs out
  const accountClosingRef = useRef(false);

  const setAccountClosing = useCallback((closing: boolean) => {
    accountClosingRef.current = closing;
    if (!closing) {
      connectionRef.current?.resume();
    }
  }, []);

  useEffect(() => {
    const nextId = currentUser?.id ?? null;
    if (prevUserIdRef.current !== nextId) {
      prevUserIdRef.current = nextId;
      accountClosingRef.current = false;
      joinAttemptIdRef.current += 1;
      leavePromiseRef.current = null;
      setIsLeaving(false);
      setIsJoiningRoom(null);
      cleanupStay();
      dispatch({ type: 'STAY_ENDED' });
    }
  }, [cleanupStay, currentUser?.id]);

  // Rebuild WebRTC peers after activeSocket and room.id are committed
  useEffect(() => {
    if (
      activeSocket &&
      state.room?.id &&
      snapshotRebuild &&
      snapshotRebuild.seq !== lastRebuiltSeqRef.current
    ) {
      lastRebuiltSeqRef.current = snapshotRebuild.seq;
      void webRtcRef.current.rebuildForSnapshot(snapshotRebuild.targets);
    }
  }, [activeSocket, state.room?.id, snapshotRebuild]);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      joinAttemptIdRef.current += 1;
      cleanupStay();
    };
  }, [cleanupStay]);

  const cancelPendingJoin = useCallback(() => {
    joinAttemptIdRef.current += 1;
    setIsJoiningRoom(null);
  }, []);

  const enterRoom = useCallback(
    async (
      targetRoomId: string,
      lurk = false,
      wishes = { camera: false, microphone: false },
      inviteCode?: string,
      isLoggedEntry = false,
      options?: { isAdminVisit?: boolean },
    ): Promise<boolean> => {
      const user = currentUserRef.current;
      if (!user) return false;

      const myJoinId = ++joinAttemptIdRef.current;
      entryWishesRef.current = wishes;
      entryMediaRequestedRef.current = false;
      setIsJoiningRoom(targetRoomId);
      setErrorMessage('');

      try {
        if (leavePromiseRef.current) {
          await leavePromiseRef.current;
        }
        if (joinAttemptIdRef.current !== myJoinId || currentUserRef.current?.id !== user.id) {
          return false;
        }

        const data = await joinRoom(targetRoomId, lurk, inviteCode);

        if (joinAttemptIdRef.current !== myJoinId || currentUserRef.current?.id !== user.id) {
          if (!lurk && data.sessionId) {
            void leaveRoom(data.room.id, data.sessionId).catch(() => {});
          }
          return false;
        }

        cleanupStay();
        stayInviteCodeRef.current = inviteCode;
        setIsLoggedVisit(isLoggedEntry);

        dispatch({
          type: 'STAY_START',
          room: data.room,
          sessionId: data.sessionId,
          myUserId: user.id,
          isLurking: lurk,
          isAdminVisit: isLoggedEntry || options?.isAdminVisit,
          initialMessages: data.messages || [],
        });

        const stayRoomId = data.room.id;
        let staySessionId = data.sessionId;

        const conn = createRoomConnection({
          getSocket: () => getSocket({ connect: false }),
          refreshSession,
          getAccessToken,
          isLoggedVisit: isLoggedEntry,
          onSuspended: reportSuspension,
          isQuiet: () => accountClosingRef.current,
          onDispatch: (action) => {
            if (action.type === 'CONNECTION_DROPPED' || action.type === 'SNAPSHOT_APPLIED') {
              abortOlderFetch(true);
            }
            // Here and not in an effect, so that it shows once.
            if (action.type === 'SNAPSHOT_APPLIED' && isNewSessionReturn(stateRef.current, action.snapshot)) {
              toast(ROOM_MESSAGES.BACK_NEW_SESSION);
            }
            if (action.type === 'SNAPSHOT_APPLIED' && action.snapshot.sessionId) {
              staySessionId = action.snapshot.sessionId;
            }
            if (action.type === 'EVENT_MESSAGE_DELETED') {
              invalidateNoteLists(queryClient);
            }
            dispatch(action);
          },
          onEnded: (reason) => {
            abortOlderFetch(true);
            connectionRef.current = null;
            setActiveSocket(null);
            setSnapshotRebuild(null);
            lastRebuiltSeqRef.current = 0;
            retryingIdsRef.current.clear();
            webRtcRef.current.teardownPeers();
            localMediaRef.current.stopLocalStream();
            disconnectSocket();
            setStreamsBySocketId({});
            setIsClosingRoom(false);
            presenceInFlightRef.current = false;
            setIsUpdatingPresence(false);
            setPresenceError('');
            stayInviteCodeRef.current = undefined;
            setIsLoggedVisit(false);

            void queryClient.invalidateQueries({ queryKey: ['rooms'] });
            void queryClient.invalidateQueries({ queryKey: ['me'] });
            void queryClient.invalidateQueries({ queryKey: ['sessions'] });

            if (reason.kind === 'auth_lost') {
              dispatch({ type: 'STAY_ENDED' });
              onSessionLostRef.current?.(stayRoomId, reason.message, lurk ? inviteCode : undefined);
              return;
            }

            if (reason.kind === 'lobby') {
              dispatch({ type: 'STAY_ENDED', statusText: reason.message });
              if (isOnRoomsPath()) {
                const beforeEntry = Boolean(reason.beforeEntry);
                if (beforeEntry) {
                  setErrorMessage(reason.message);
                  void queryClient.invalidateQueries({ queryKey: ['rooms', 'preview'] });
                }
                onStayEndedRef.current?.({
                  sessionId: staySessionId,
                  cause: reason.cause,
                  isLurking: lurk,
                  message: reason.message,
                  beforeEntry,
                });
              } else {
                toast(reason.message);
              }
            }
          },
          onToast: (message) => {
            toast(message);
          },
          onSnapshotApplied: (snapshot) => {
            if (!entryMediaRequestedRef.current) {
              entryMediaRequestedRef.current = true;
              const wants = entryWishesRef.current;
              // The state does not hold the snapshot yet, so the limit is checked on it here.
              const camera = wants.camera && canTurnCameraOn(snapshot.participants, user.id);
              if (!lurk && wants.camera && !camera) toast(CAMERA_LIMIT_TEXT);
              if (!lurk && (camera || wants.microphone)) {
                void localMediaRef.current.requestMedia({ mic: wants.microphone, camera });
              }
            }
            const targets = snapshot.participants
              .filter((p) => (lurk || p.userId !== user.id) && p.connected && p.socketId)
              .map((p) => p.socketId as string);
            setSnapshotRebuild({ seq: ++snapshotRebuildSeqRef.current, targets });
          },
          getJoinParams: () => {
            const s = stateRef.current;
            const selfEntry = selectMe(s);
            const confirmedPresence = selfEntry?.studyPresence;
            return {
              roomId: stayRoomId,
              sessionId: s.sessionId ?? staySessionId ?? undefined,
              lurk,
              ...(lurk && inviteCode ? { inviteCode } : {}),
              mediaState: { ...localMediaRef.current.mediaStateRef.current },
              status: confirmedPresence
                ? toLegacyStatus(confirmedPresence)
                : (selfEntry?.status ?? 'reading'),
              ...(confirmedPresence ? { studyPresence: confirmedPresence } : {}),
            };
          },
          getOutbox: () => stateRef.current.outbox,
          getHeldMessages: () => stateRef.current.messages,
          getMessagesPage: (roomId, before, signal) =>
            getMessages(roomId, before, signal, inviteCode),
        });

        connectionRef.current = conn;
        conn.start();
        setActiveSocket(conn.getActiveSocket());

        void queryClient.invalidateQueries({ queryKey: ['me'] });
        return true;
      } catch (error) {
        if (joinAttemptIdRef.current === myJoinId) {
          setErrorMessage(errorText(error));
          void queryClient.invalidateQueries({ queryKey: ['rooms', 'preview'] });
        }
        return false;
      } finally {
        if (joinAttemptIdRef.current === myJoinId) {
          setIsJoiningRoom(null);
        }
      }
    },
    [abortOlderFetch, cleanupStay, queryClient],
  );

  const leaveCurrentRoom = useCallback(async (): Promise<void> => {
    joinAttemptIdRef.current += 1;
    setIsJoiningRoom(null);

    const activeRoomId = stateRef.current.room?.id ?? null;
    const activeSessionId = stateRef.current.sessionId;
    const wasLurking = stateRef.current.isLurking;
    const conn = connectionRef.current;
    const sock = conn?.getActiveSocket();

    if (conn?.isLive() && sock && activeRoomId) {
      sock.emit('room:leave', { roomId: activeRoomId, sessionId: activeSessionId });
    }

    const shouldHttpLeave = Boolean(activeRoomId && activeSessionId && !wasLurking);
    let leavePromise: Promise<void> | null = null;
    if (shouldHttpLeave && activeRoomId && activeSessionId) {
      setIsLeaving(true);
      leavePromise = (async () => {
        try {
          await leaveRoom(activeRoomId, activeSessionId);
        } catch {
          // ignore leave error on teardown
        } finally {
          void queryClient.invalidateQueries({ queryKey: ['rooms'] });
          void queryClient.invalidateQueries({ queryKey: ['me'] });
          void queryClient.invalidateQueries({ queryKey: ['sessions'] });
          if (leavePromiseRef.current === leavePromise) {
            leavePromiseRef.current = null;
            setIsLeaving(false);
          }
        }
      })();
      leavePromiseRef.current = leavePromise;
    } else {
      void queryClient.invalidateQueries({ queryKey: ['rooms'] });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    }

    cleanupStay();
    dispatch({ type: 'STAY_ENDED', statusText: ROOM_MESSAGES.LEFT_ROOM });
    onStayEndedRef.current?.({
      sessionId: activeSessionId,
      cause: 'left',
      isLurking: wasLurking,
    });

    if (leavePromise) {
      await leavePromise;
    }
  }, [cleanupStay, queryClient]);

  const emitChatAck = useCallback(
    (
      conn: RoomConnection,
      roomId: string,
      sessionId: string,
      body: string,
      clientMessageId: string,
      questionId: string | null = null,
      mentionIds?: string[],
    ) => {
      const payload = {
        roomId,
        sessionId,
        body,
        ...(questionId ? { questionId } : {}),
        ...(mentionIds && mentionIds.length > 0 ? { mentionIds } : {}),
        clientMessageId,
      };
      void conn.send('chat:send', payload, { silent: true }).then((res) => {
        retryingIdsRef.current.delete(clientMessageId);
        if (res.ok) {
          dispatch({
            type: 'OUTBOX_ACK_OK',
            clientMessageId,
            message: extractChatMessage(res.data),
          });
          return;
        }
        if ('local' in res && res.local === 'dropped') {
          return;
        }
        const failure = mapChatSendFailure(res);
        dispatch({
          type: 'OUTBOX_ACK_FAIL',
          clientMessageId,
          reason: failure.reason,
          code: failure.code,
        });
      });
    },
    [],
  );

  const groupQuery = useQuery({
    queryKey: ['groups', state.groupId, 'room-members'],
    queryFn: () => getGroup(state.groupId!),
    enabled: Boolean(state.groupId && currentUser),
    retry: false,
    gcTime: 0,
  });

  const myGroupsQuery = useQuery({
    ...groupsQueryOptions,
    enabled: Boolean(state.groupId && currentUser),
    retry: false,
  });

  const roomGroup = useMemo<{ id: string; name: string } | null>(() => {
    if (!state.groupId) return null;
    const match = myGroupsQuery.data?.groups.find((g) => g.id === state.groupId);
    if (match) return { id: match.id, name: match.name };
    const loaded = groupQuery.data?.group;
    if (loaded && loaded.id === state.groupId) return { id: loaded.id, name: loaded.name };
    return null;
  }, [groupQuery.data, myGroupsQuery.data, state.groupId]);

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    const myId = currentUser?.id ?? null;
    const byId = new Map<string, MentionCandidate>();
    for (const p of state.participants) {
      if (p.userId === myId) continue;
      byId.set(p.userId, {
        userId: p.userId,
        username: p.username,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
      });
    }
    const members = groupQuery.data?.group.members ?? [];
    for (const m of members) {
      if (m.userId === myId || byId.has(m.userId)) continue;
      byId.set(m.userId, {
        userId: m.userId,
        username: m.username,
        displayName: m.displayName,
        avatarUrl: m.avatarUrl,
      });
    }
    return Array.from(byId.values());
  }, [currentUser?.id, groupQuery.data, state.participants]);

  const mentionCandidatesRef = useRef<MentionCandidate[]>(mentionCandidates);
  mentionCandidatesRef.current = mentionCandidates;

  const sendMessage = useCallback(
    (body: string, questionId: string | null = null): boolean => {
      const trimmed = body.trim();
      const s = stateRef.current;
      const conn = connectionRef.current;
      if (!trimmed || !s.room || !s.sessionId || !conn) return false;
      const normalizedQId = questionId || null;
      const detectedMentions = idsIn(trimmed, mentionCandidatesRef.current);
      const mentionIds = detectedMentions.length > 0 ? detectedMentions : undefined;
      if (!conn.isLive()) {
        const payload = {
          roomId: s.room.id,
          sessionId: s.sessionId,
          body: trimmed,
          ...(normalizedQId ? { questionId: normalizedQId } : {}),
          ...(mentionIds ? { mentionIds } : {}),
        };
        void conn.send('chat:send', payload);
        return false;
      }
      const clientMessageId = crypto.randomUUID();
      dispatch({
        type: 'OUTBOX_ENQUEUE',
        clientMessageId,
        body: trimmed,
        questionId: normalizedQId,
        mentionIds,
      });
      emitChatAck(conn, s.room.id, s.sessionId, trimmed, clientMessageId, normalizedQId, mentionIds);
      return true;
    },
    [emitChatAck],
  );

  const retryMessage = useCallback(
    (clientMessageId: string): void => {
      const s = stateRef.current;
      const conn = connectionRef.current;
      if (!conn?.isLive() || !s.room || !s.sessionId) return;
      if (retryingIdsRef.current.has(clientMessageId)) return;
      const item = s.outbox.find(
        (entry) =>
          entry.clientMessageId === clientMessageId &&
          entry.state === 'failed' &&
          entry.code !== 'MESSAGE_NOT_FOUND',
      );
      if (!item) return;
      retryingIdsRef.current.add(clientMessageId);
      dispatch({ type: 'OUTBOX_RETRY', clientMessageId });
      emitChatAck(
        conn,
        s.room.id,
        s.sessionId,
        item.body,
        clientMessageId,
        item.questionId ?? null,
        item.mentionIds,
      );
    },
    [emitChatAck],
  );

  const deleteOutboxMessage = useCallback((clientMessageId: string): void => {
    dispatch({ type: 'OUTBOX_DELETE', clientMessageId });
  }, []);

  const loadOlderMessages = useCallback(async (): Promise<void> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn?.isLive() || !s.hasOlder) return;
    if (olderFetchRef.current || s.older.status === 'loading') return;
    const before = s.messages[0]?.id;
    if (!before) return;

    const myStayGen = stayGenRef.current;
    const roomId = s.room.id;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), OLDER_TIMEOUT_MS);
    olderFetchRef.current = { abort, timer };

    dispatch({ type: 'OLDER_LOAD_START', before });
    try {
      const res = await getMessages(roomId, before, abort.signal, stayInviteCodeRef.current);
      clearTimeout(timer);
      if (olderFetchRef.current?.abort === abort) {
        olderFetchRef.current = null;
      }
      if (myStayGen !== stayGenRef.current || !connectionRef.current?.isLive()) {
        return;
      }
      dispatch({
        type: 'OLDER_LOAD_OK',
        before,
        messages: res.messages,
        hasMore: res.hasMore,
      });
    } catch {
      clearTimeout(timer);
      if (olderFetchRef.current?.abort === abort) {
        olderFetchRef.current = null;
      }
      if (myStayGen !== stayGenRef.current) {
        return;
      }
      dispatch({ type: 'OLDER_LOAD_FAIL', before });
    }
  }, []);

  const setGoals = useCallback(async (goals: GoalInput[]): Promise<CommandResult> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn) {
      return { ok: false, message: ROOM_MESSAGES.OFFLINE };
    }
    if (!conn.isLive()) {
      await conn.send('goal:set', { roomId: s.room.id, goals }, { silent: true });
      return { ok: false, message: '' };
    }
    const res = await conn.send('goal:set', { roomId: s.room.id, goals }, { silent: true });
    if (res.ok) return { ok: true };
    return {
      ok: false,
      code: res.code,
      message: getGoalErrorMessage(res),
    };
  }, []);

  const toggleGoal = useCallback(async (goalId: string, done: boolean): Promise<void> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn) return;
    if (!conn.isLive()) {
      await conn.send('goal:toggle', { roomId: s.room.id, goalId, done }, { silent: true });
      return;
    }
    const res = await conn.send('goal:toggle', { roomId: s.room.id, goalId, done }, { silent: true });
    if (!res.ok) {
      toast(getGoalErrorMessage(res));
    }
  }, []);

  const askQuestion = useCallback(
    async (body: string, isAnonymous: boolean): Promise<CommandResult> => {
      const s = stateRef.current;
      const conn = connectionRef.current;
      if (!s.room || !conn) {
        return { ok: false, message: ROOM_MESSAGES.OFFLINE };
      }
      if (!conn.isLive()) {
        await conn.send('question:ask', { roomId: s.room.id, body, isAnonymous }, { silent: true });
        return { ok: false, message: '' };
      }
      const res = await conn.send('question:ask', { roomId: s.room.id, body, isAnonymous }, { silent: true });
      if (res.ok) return { ok: true };
      return {
        ok: false,
        code: res.code,
        message: getQuestionErrorMessage(res),
      };
    },
    [],
  );

  const voteQuestion = useCallback(async (questionId: string, vote: boolean): Promise<void> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn) return;
    if (!conn.isLive()) {
      await conn.send('question:vote', { roomId: s.room.id, questionId, vote }, { silent: true });
      return;
    }
    const res = await conn.send(
      'question:vote',
      { roomId: s.room.id, questionId, vote },
      { silent: true },
    );
    if (!res.ok) {
      toast(getQuestionErrorMessage(res));
    }
  }, []);

  const acceptAnswer = useCallback(async (questionId: string, messageId: string): Promise<void> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn) return;
    const wasLive = conn.isLive();
    const res = await conn.send(
      'question:accept',
      { roomId: s.room.id, questionId, messageId },
      { silent: true },
    );
    if (wasLive && !res.ok) {
      toast(getQuestionErrorMessage(res));
    }
  }, []);

  const deleteMessage = useCallback(async (messageId: string): Promise<CommandResult> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn || !conn.isLive()) {
      return { ok: false, message: ROOM_MESSAGES.OFFLINE };
    }
    const res = await conn.send(
      'message:delete',
      { roomId: s.room.id, messageId },
      { silent: true },
    );
    if (res.ok) return { ok: true };
    return {
      ok: false,
      code: res.code,
      message: ackErrorText(res, { MESSAGE_NOT_FOUND: ROOM_MESSAGES.MESSAGE_DELETED }),
    };
  }, []);

  const deleteQuestion = useCallback(async (questionId: string): Promise<CommandResult> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn || !conn.isLive()) {
      return { ok: false, message: ROOM_MESSAGES.OFFLINE };
    }
    const res = await conn.send(
      'question:delete',
      { roomId: s.room.id, questionId },
      { silent: true },
    );
    if (res.ok) return { ok: true };
    return {
      ok: false,
      code: res.code,
      message: ackErrorText(res, { QUESTION_NOT_FOUND: ROOM_MESSAGES.QUESTION_NOT_FOUND }),
    };
  }, []);

  const toggleReaction = useCallback(async (messageId: string, reaction: ReactionType) => {
    const s = stateRef.current;
    const userId = currentUserRef.current?.id;
    if (!s.room || !userId || !connectionRef.current) return;
    const msg = s.messages.find((m) => m.id === messageId);
    const hasMine = msg?.reactions.some((r) => r.reaction === reaction && r.userId === userId);
    await connectionRef.current.send(hasMine ? 'reaction:remove' : 'reaction:send', {
      roomId: s.room.id,
      messageId,
      reaction,
    });
  }, []);

  const setPhase = useCallback(async (phase: RoomPhase) => {
    const s = stateRef.current;
    if (!s.room || !connectionRef.current) return;
    await connectionRef.current.send('room:phase:set', { roomId: s.room.id, phase });
  }, []);

  const setStatus = useCallback(async (status: ParticipantStatus) => {
    const s = stateRef.current;
    if (!s.room || !connectionRef.current) return;
    await connectionRef.current.send('participant:status', { roomId: s.room.id, status });
  }, []);

  const clearPresenceError = useCallback(() => {
    setPresenceError('');
  }, []);

  const setStudyPresence = useCallback(async (nextPresence: StudyPresence): Promise<CommandResult> => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn) {
      return { ok: false, message: ROOM_MESSAGES.OFFLINE };
    }
    if (presenceInFlightRef.current) {
      return { ok: false, message: '' };
    }

    let sanitizedActivity: string | undefined;
    if (nextPresence.activity !== undefined) {
      const validation = validateActivity(nextPresence.activity);
      if (!validation.ok) {
        setPresenceError(validation.error);
        return { ok: false, message: validation.error };
      }
      sanitizedActivity = validation.value;
    }

    const studyPresence: StudyPresence =
      sanitizedActivity !== undefined
        ? { availability: nextPresence.availability, activity: sanitizedActivity }
        : { availability: nextPresence.availability };
    const status = toLegacyStatus(studyPresence);

    presenceInFlightRef.current = true;
    setIsUpdatingPresence(true);
    setPresenceError('');
    const myGen = stayGenRef.current;

    try {
      const res = await conn.send(
        'participant:status',
        { roomId: s.room.id, status, studyPresence },
        { silent: true },
      );
      if (myGen !== stayGenRef.current) {
        return { ok: false, message: '' };
      }
      if (!res.ok) {
        const message = ackErrorText(res);
        setPresenceError(message);
        return { ok: false, code: res.code, message };
      }
      return { ok: true };
    } finally {
      if (myGen === stayGenRef.current) {
        presenceInFlightRef.current = false;
        setIsUpdatingPresence(false);
      }
    }
  }, []);

  const startPomodoro = useCallback(
    async (cycleType: PomodoroCycleType, durationMinutes: number) => {
      const s = stateRef.current;
      if (!s.room || !connectionRef.current) return;
      await connectionRef.current.send('pomodoro:start', {
        roomId: s.room.id,
        sessionId: s.sessionId,
        cycleType,
        durationMinutes,
      });
    },
    [],
  );

  const togglePomodoro = useCallback(async () => {
    const s = stateRef.current;
    if (!s.room || !s.timer || !connectionRef.current) return;
    await connectionRef.current.send(
      s.timer.status === 'running' ? 'pomodoro:pause' : 'pomodoro:resume',
      { roomId: s.room.id },
    );
  }, []);

  const cancelPomodoro = useCallback(async () => {
    const s = stateRef.current;
    if (!s.room || !connectionRef.current) return;
    await connectionRef.current.send('pomodoro:cancel', { roomId: s.room.id });
  }, []);

  const closeRoom = useCallback(async () => {
    const s = stateRef.current;
    if (!s.room || !selectIsHost(s) || !connectionRef.current) return;
    setIsClosingRoom(true);
    setErrorMessage('');
    const res = await connectionRef.current.send('room:close', { roomId: s.room.id });
    if (!res.ok) {
      setIsClosingRoom(false);
    }
  }, []);

  const participants: RoomParticipant[] = useMemo(
    () =>
      others.map((p) => ({
        ...p,
        isCameraOn: p.isCameraOn && (VIEWERS_SEE_VIDEO || !state.isLurking),
        stream: p.socketId ? (streamsBySocketId[p.socketId] ?? null) : null,
      })),
    [others, state.isLurking, streamsBySocketId],
  );

  const formattedPomodoroTime = formatCountdown(state.timer, nowMs, state.clockOffsetMs);

  const value: RoomContextValue = {
    room: state.room,
    groupId: state.groupId,
    roomGroup,
    sessionId: state.sessionId,
    connection: state.connection,
    isLurking: state.isLurking,
    isAdminVisit: state.isAdminVisit,
    phase: state.phase,
    timer: state.timer,
    formattedPomodoroTime,
    participants,
    mentionCandidates,
    visibleCount,
    connectedCount,
    goalsByUserId: state.goalsByUserId,
    seenNames: state.seenNames,
    questions: state.questions,
    askedIds: state.askedIds,
    votedIds: state.votedIds,
    messages: state.messages,
    outbox: state.outbox,
    hasOlder: state.hasOlder,
    reachedStart: state.reachedStart,
    older: state.older,
    missedSince: state.missedSince,
    lastOlderAddedCount: state.lastOlderAddedCount,
    chatLocked,
    myStatus,
    myPresence,
    isUpdatingPresence,
    presenceError,
    clearPresenceError,
    myRole,
    isHost,
    canControl,
    statusText: state.statusText,
    statusLog: state.statusLog,
    viewerCount: state.viewerCount,
    isOlderTab,
    focusEnabled: focus.enabled,
    setFocusEnabled: focus.setEnabled,
    focusFolded: focus.folded,
    focusHolding: focus.holding,
    openPanel: focus.openPanel,
    errorMessage,
    setErrorMessage,
    isJoiningRoom,
    isLeaving,
    isClosingRoom,
    isMicOn: localMedia.isMicOn,
    isCameraOn: localMedia.isCameraOn,
    hasLocalStream: Boolean(localMedia.localStreamRef.current),
    bindLocalVideo: localMedia.bindLocalVideo,
    toggleMic: isOlderTab ? ignore : localMedia.toggleMic,
    toggleCamera: isOlderTab ? ignore : localMedia.toggleCamera,
    enterRoom,
    isLoggedVisit,
    cancelPendingJoin,
    leaveCurrentRoom,
    setAccountClosing,
    sendMessage,
    retryMessage,
    deleteOutboxMessage,
    loadOlderMessages,
    toggleReaction,
    setGoals,
    toggleGoal,
    askQuestion,
    voteQuestion,
    acceptAnswer,
    deleteMessage,
    deleteQuestion,
    setPhase,
    setStatus,
    setStudyPresence,
    startPomodoro,
    togglePomodoro,
    cancelPomodoro,
    closeRoom,
  };

  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
};

/** False outside a room, so that a tile can be shown on its own. */
export function useIsOlderTab(): boolean {
  return useContext(RoomContext)?.isOlderTab ?? false;
}

/** False outside a room, like the hook above. */
export function useLoggedVisit(): boolean {
  return useContext(RoomContext)?.isLoggedVisit ?? false;
}

/** True while Focus Mode is holding notices back. */
export function useFocusHolding(): boolean {
  return useContext(RoomContext)?.focusHolding ?? false;
}

export function useRoom(): RoomContextValue {
  const ctx = useContext(RoomContext);
  if (!ctx) {
    throw new Error('useRoom must be used within a RoomProvider');
  }
  return ctx;
}
