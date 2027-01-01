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
  MediaSource,
  ParticipantStatus,
  PomodoroCycleType,
  PomodoroState,
  PreviewState,
  Question,
  ReactionType,
  Room,
  RoomPhase,
  RoomSeating,
  RoomLeaveResult,
} from '@nexus/contracts';
import { getAccessToken, refreshSession, reportSuspension, type HttpError } from '../../../lib/http';
import { disconnectSocket, getSocket, type TypedSocket } from '../../../lib/socket';
import { getGroup, groupsQueryOptions } from '../../../services/groupService';
import { invalidateNoteLists } from '../../../services/noteService';
import { getMessages, getRoomEntry, getRoomPreview, joinRoom, leaveRoom } from '../../../services/roomService';
import { idsIn, type MentionCandidate } from '../../chat';
import {
  createRoomMediaClient,
  type DisplayMediaDevicesLike,
  type MediaSocketLike,
  type RoomMediaClientStatus,
  type RoomMediaSourceState,
} from '../media/mediaClient';
import { createDocumentVisibilitySource } from '../media/videoVisibility';
import type { RoomParticipant, StudyPresence } from '../types';
import type { StayEndCause } from './afterStay';
import { resolveStudyPresence, toLegacyStatus, validateActivity } from './presence';
import { useFocusMode } from './useFocusMode';
import { isUncertainEntry, matchesEntry } from './admission';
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

export interface RoomCallPeer {
  sources: MediaSource[];
  videoTrack?: MediaStreamTrack | null;
  screenTrack?: MediaStreamTrack | null;
}

export interface RoomCallState {
  status: RoomMediaClientStatus;
  grantId: string | null;
  mediaEpoch: number | null;
  errorCode: string | null;
  revocationPending: boolean;
  audioPlaybackBlocked: boolean;
  anotherTabActive: boolean;
  cameraSlotFull: boolean;
  sources: {
    microphone: RoomMediaSourceState;
    camera: RoomMediaSourceState;
    screen_share: RoomMediaSourceState;
  };
  inCallCount: number;
  peersByUserId: Record<string, RoomCallPeer>;
  remoteAudioTracks: MediaStreamTrack[];
  localPreviewTrack: MediaStreamTrack | null;
  localCameraTrack: MediaStreamTrack | null;
  localScreenTrack: MediaStreamTrack | null;
}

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
  seating: RoomSeating | null;
  statusLog: { id: number; text: string }[];
  viewerCount: number;
  previewEnabled: boolean;
  previewPending: boolean;
  watchers: { userId: string; displayName: string }[];
  isDeepFocus: boolean;
  isOlderTab: boolean;
  focusEnabled: boolean;
  setFocusEnabled: (enabled: boolean) => void;
  focusFolded: boolean;
  focusHolding: boolean;
  openPanel: () => void;
  errorMessage: string;
  entryErrorCode: string | undefined;
  setErrorMessage: (message: string) => void;
  isJoiningRoom: string | null;
  isLeaving: boolean;
  isClosingRoom: boolean;
  callState: RoomCallState;
  joinCall: () => Promise<void>;
  cancelJoinCall: () => Promise<void>;
  leaveCall: () => Promise<void>;
  playCallAudio: () => Promise<void>;
  toggleCallMic: (next: boolean) => Promise<void>;
  previewCamera: () => Promise<void>;
  cancelCameraPreview: () => void;
  shareCamera: () => Promise<void>;
  stopCamera: () => Promise<void>;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  dismissCameraSlotFull: () => void;
  setPreviewLocked: (locked: boolean) => Promise<void>;
  enterDeepFocus: () => Promise<void>;
  exitDeepFocus: () => void;
  setVisibleRemoteUsers: (userIds: readonly string[]) => void;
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
    options?: { isAdminVisit?: boolean; onSeat?: (seatId: string | undefined, isStillSeated: () => boolean) => void },
  ) => Promise<boolean>;
  /** Watching that an admin's logged entry allows. */
  isLoggedVisit: boolean;
  cancelPendingJoin: () => void;
  leaveCurrentRoom: (options?: { stayOnPage?: boolean }) => Promise<void>;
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

const IDLE_CALL_SOURCES: RoomCallState['sources'] = {
  microphone: { status: 'off', errorCode: null },
  camera: { status: 'off', errorCode: null },
  screen_share: { status: 'off', errorCode: null },
};

export const RoomProvider: React.FC<RoomProviderProps> = ({
  currentUser,
  onSessionLost,
  onStayEnded,
  children,
}) => {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(roomReducer, initialRoomState);
  const [errorMessage, setErrorMessage] = useState('');
  const [entryErrorCode, setEntryErrorCode] = useState<string>();
  const [isJoiningRoom, setIsJoiningRoom] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isClosingRoom, setIsClosingRoom] = useState(false);
  const [isUpdatingPresence, setIsUpdatingPresence] = useState(false);
  const [presenceError, setPresenceError] = useState('');
  const [activeSocket, setActiveSocket] = useState<TypedSocket | null>(null);
  const [, setMediaTick] = useState(0);
  const [cameraSlotFullDismissed, setCameraSlotFullDismissed] = useState(false);
  const [isDeepFocus, setIsDeepFocus] = useState(false);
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
  const mediaClientRef = useRef<ReturnType<typeof createRoomMediaClient> | null>(null);
  const joinAttemptIdRef = useRef(0);
  const pendingEntryRef = useRef<{ cancel: () => void } | null>(null);
  const ownedStayRef = useRef<{ modern: boolean; requestId?: string } | null>(null);
  const leavePromiseRef = useRef<Promise<void> | null>(null);
  const prevUserIdRef = useRef<string | null>(currentUser?.id ?? null);
  const retryingIdsRef = useRef<Set<string>>(new Set());
  const olderFetchRef = useRef<{ abort: AbortController; timer: ReturnType<typeof setTimeout> } | null>(
    null,
  );
  const stayGenRef = useRef(0);
  const stayInviteCodeRef = useRef<string | undefined>(undefined);
  const presenceInFlightRef = useRef(false);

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

  const isRoomLive = state.connection === 'live';
  const liveRoomId = state.room?.id ?? null;
  const liveSessionId = state.sessionId;
  const liveUserId = currentUser?.id ?? null;

  useEffect(() => {
    if (!isRoomLive || !liveRoomId || !liveSessionId || !liveUserId || !activeSocket) {
      return;
    }
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    const client = createRoomMediaClient({
      roomId: liveRoomId,
      sessionId: liveSessionId,
      userId: liveUserId,
      role: state.isLurking ? 'watch' : 'seated',
      socket: activeSocket as unknown as MediaSocketLike,
      mediaDevices,
      displayMedia: (mediaDevices as DisplayMediaDevicesLike | null) ?? null,
      visibilitySource: typeof document !== 'undefined' ? createDocumentVisibilitySource(document) : undefined,
    });
    mediaClientRef.current = client;
    setCameraSlotFullDismissed(false);
    setMediaTick((t) => t + 1);
    const unsub = client.subscribe(() => {
      setMediaTick((t) => t + 1);
    });
    return () => {
      unsub();
      if (mediaClientRef.current === client) {
        mediaClientRef.current = null;
      }
      client.dispose();
      setMediaTick((t) => t + 1);
    };
  }, [isRoomLive, liveRoomId, liveSessionId, liveUserId, state.isLurking, activeSocket]);

  const client = mediaClientRef.current;
  const rawClientState = client?.getState();
  const rawPeers = client?.getPeers() ?? {};

  const callState: RoomCallState = rawClientState
    ? {
        status: rawClientState.status,
        grantId: rawClientState.grantId,
        mediaEpoch: rawClientState.mediaEpoch,
        errorCode: rawClientState.errorCode,
        revocationPending: rawClientState.revocationPending,
        audioPlaybackBlocked: rawClientState.audioPlaybackBlocked,
        anotherTabActive: rawClientState.errorCode === 'MEDIA_IN_USE',
        cameraSlotFull:
          !cameraSlotFullDismissed && rawClientState.sources.camera.errorCode === 'SOURCE_FULL',
        sources: rawClientState.sources,
        inCallCount: state.inCallCount,
        peersByUserId: rawPeers,
        remoteAudioTracks: client?.getRemoteAudioTracks() ?? [],
        localPreviewTrack: client?.getLocalPreviewTrack() ?? null,
        localCameraTrack: client?.getLocalCameraTrack() ?? null,
        localScreenTrack: client?.getLocalScreenTrack() ?? null,
      }
    : {
        status: 'idle',
        grantId: null,
        mediaEpoch: null,
        errorCode: null,
        revocationPending: false,
        audioPlaybackBlocked: false,
        anotherTabActive: false,
        cameraSlotFull: false,
        sources: IDLE_CALL_SOURCES,
        inCallCount: state.inCallCount,
        peersByUserId: {},
        remoteAudioTracks: [],
        localPreviewTrack: null,
        localCameraTrack: null,
        localScreenTrack: null,
      };

  const announce = useCallback((text: string) => dispatch({ type: 'ANNOUNCE', text }), []);
  const muteMicForFocus = useCallback(() => {
    const c = mediaClientRef.current;
    if (c && c.getState().sources.microphone.status !== 'off') {
      void c.cancelPendingSource('microphone');
    }
  }, []);
  const focus = useFocusMode({
    roomId: state.room?.id ?? null,
    isLive: state.connection === 'live',
    timer: state.timer,
    isLurking: state.isLurking,
    isMicOn: callState.sources.microphone.status !== 'off',
    muteMic: muteMicForFocus,
    announce,
  });

  // A newer tab took over: leave any active call here.
  useEffect(() => {
    if (!isOlderTab) return;
    void mediaClientRef.current?.leaveCall();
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
    ownedStayRef.current = null;
    retryingIdsRef.current.clear();
    setIsDeepFocus(false);
    setCameraSlotFullDismissed(false);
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
      pendingEntryRef.current?.cancel();
      pendingEntryRef.current = null;
      leavePromiseRef.current = null;
      setIsLeaving(false);
      setIsJoiningRoom(null);
      cleanupStay();
      dispatch({ type: 'STAY_ENDED' });
    }
  }, [cleanupStay, currentUser?.id]);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      joinAttemptIdRef.current += 1;
      pendingEntryRef.current?.cancel();
      pendingEntryRef.current = null;
      cleanupStay();
    };
  }, [cleanupStay]);

  const cancelPendingJoin = useCallback(() => {
    if (!pendingEntryRef.current) return;
    joinAttemptIdRef.current += 1;
    pendingEntryRef.current.cancel();
    pendingEntryRef.current = null;
    setIsJoiningRoom(null);
  }, []);

  const enterRoom = useCallback(
    async (
      targetRoomId: string,
      lurk = false,
      _wishes = { camera: false, microphone: false },
      inviteCode?: string,
      isLoggedEntry = false,
      options?: { isAdminVisit?: boolean; onSeat?: (seatId: string | undefined, isStillSeated: () => boolean) => void },
    ): Promise<boolean> => {
      const user = currentUserRef.current;
      if (!user) return false;

      if (pendingEntryRef.current) return false;

      const myJoinId = ++joinAttemptIdRef.current;
      const isCurrent = () =>
        joinAttemptIdRef.current === myJoinId && currentUserRef.current?.id === user.id;
      let requestId: string | undefined;
      let pendingConnection: RoomConnection | undefined;
      let finishEntry: ((entered: boolean) => void) | undefined;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const pending = {
        cancel: () => {
          finishEntry?.(false);
          const conn = pendingConnection;
          if (connectionRef.current === conn) {
            connectionRef.current = null;
            setActiveSocket(null);
          }
          if (requestId && currentUserRef.current?.id === user.id) {
            const cancellation = (async () => {
              const cancel = async () => {
                const { entry } = await getRoomEntry(requestId!, 'DELETE');
                return entry.requestId === requestId && entry.state === 'seated' && entry.roomId === targetRoomId
                  ? { roomId: entry.roomId, sessionId: entry.sessionId }
                  : null;
              };
              if (conn) await conn.cancelEntry(cancel);
              else await cancel();
            })().catch(() => {
              if (joinAttemptIdRef.current === myJoinId + 1 && currentUserRef.current?.id === user.id) {
                setErrorMessage('Cancellation could not be confirmed. Check the table before trying again.');
              }
            }).finally(() => {
              if (leavePromiseRef.current === cancellation) leavePromiseRef.current = null;
            });
            leavePromiseRef.current = cancellation;
          } else {
            conn?.stop();
          }
        },
      };
      pendingEntryRef.current = pending;
      setIsJoiningRoom(targetRoomId);
      setErrorMessage('');
      setEntryErrorCode(undefined);

      try {
        if (leavePromiseRef.current) await leavePromiseRef.current;
        if (!isCurrent()) return false;
        const existing = stateRef.current;
        if (existing.room && ownedStayRef.current?.modern) {
          if (existing.room.id === targetRoomId && existing.isLurking === lurk && connectionRef.current?.isLive()) {
            return true;
          }
          throw Object.assign(new Error('Leave your current table before entering this one.'), { code: 'ALREADY_SEATED' });
        }

        // previewEnabled is the capability field added alongside correlated admission.
        const preview = await getRoomPreview(targetRoomId, inviteCode, AbortSignal.timeout(3_000)).catch(() => null);
        if (!isCurrent()) return false;
        const modern = preview?.preview?.previewEnabled !== undefined || Boolean(preview?.join.allowed && !preview.preview);
        requestId = modern && !lurk ? crypto.randomUUID() : undefined;
        let data;
        try {
          data = await joinRoom(targetRoomId, lurk, inviteCode, requestId);
        } catch (error) {
          if (!requestId || !isCurrent() || !isUncertainEntry(error as HttpError)) throw error;
          const { entry } = await getRoomEntry(requestId).catch(() => { throw error; });
          if (!isCurrent() || !matchesEntry(entry, requestId, targetRoomId)) throw error;
          // Replaying the same operation recovers the normal room envelope.
          data = await joinRoom(targetRoomId, lurk, inviteCode, requestId);
        }

        if (!isCurrent()) {
          if (!requestId && !lurk && !data.entry && data.sessionId) {
            void leaveRoom(data.room.id, data.sessionId).catch(() => {});
          }
          return false;
        }

        cleanupStay();
        stayInviteCodeRef.current = inviteCode;
        setIsLoggedVisit(isLoggedEntry);
        const needsSnapshot = modern || Boolean(data.entry);
        const admit = () => {
          ownedStayRef.current = { modern: needsSnapshot, requestId };
          dispatch({
            type: 'STAY_START',
            room: data.room,
            sessionId: data.sessionId,
            myUserId: user.id,
            isLurking: lurk,
            isAdminVisit: isLoggedEntry || options?.isAdminVisit,
            initialMessages: data.messages || [],
          });
        };
        if (!needsSnapshot) admit();

        const stayRoomId = data.room.id;
        let staySessionId = data.sessionId;
        let entered = !needsSnapshot;
        const confirmation = needsSnapshot ? new Promise<boolean>((resolve) => {
          finishEntry = resolve;
          timeout = setTimeout(() => {
            if (!isCurrent()) return;
            setErrorMessage('Entry could not be confirmed. Try again.');
            pending.cancel();
          }, 25_000);
        }) : null;

        const conn = createRoomConnection({
          getSocket: () => getSocket({ connect: false }),
          refreshSession,
          getAccessToken,
          isLoggedVisit: isLoggedEntry,
          admission: {
            modern: needsSnapshot,
            userId: user.id,
            requestId,
            entry: data.entry,
            checkOwnedEntry: requestId ? async () => {
              try {
                const { entry } = await getRoomEntry(requestId!);
                return isCurrent() && matchesEntry(entry, requestId!, stayRoomId, data.entry);
              } catch {
                return false;
              }
            } : undefined,
          },
          onSuspended: reportSuspension,
          isQuiet: () => accountClosingRef.current,
          onDispatch: (action) => {
            if (!entered && !isCurrent()) return;
            if (action.type === 'SNAPSHOT_APPLIED' && !entered) {
              entered = true;
              admit();
              pendingConnection = undefined;
              finishEntry?.(true);
            }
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
            ownedStayRef.current = null;
            setActiveSocket(null);
            retryingIdsRef.current.clear();
            disconnectSocket();
            setIsDeepFocus(false);
            setCameraSlotFullDismissed(false);
            setIsClosingRoom(false);
            presenceInFlightRef.current = false;
            setIsUpdatingPresence(false);
            setPresenceError('');
            stayInviteCodeRef.current = undefined;
            setIsLoggedVisit(false);

            void queryClient.invalidateQueries({ queryKey: ['rooms'] });
            void queryClient.invalidateQueries({ queryKey: ['me'] });
            void queryClient.invalidateQueries({ queryKey: ['sessions'] });

            if (!entered) {
              finishEntry?.(false);
              if (reason.kind === 'lobby') {
                setErrorMessage(reason.message);
                setEntryErrorCode(reason.code);
                if (requestId) void getRoomEntry(requestId, 'DELETE').catch(() => {});
                void queryClient.invalidateQueries({ queryKey: ['rooms', 'preview'] });
              }
              if (reason.kind !== 'auth_lost') return;
            }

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
          getJoinParams: () => {
            const s = stateRef.current;
            const selfEntry = selectMe(s);
            const confirmedPresence = selfEntry?.studyPresence;
            return {
              roomId: stayRoomId,
              sessionId: (entered ? s.sessionId : null) ?? staySessionId ?? undefined,
              lurk,
              ...(lurk && inviteCode ? { inviteCode } : {}),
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
        if (needsSnapshot) pendingConnection = conn;
        conn.start();
        setActiveSocket(conn.getActiveSocket());

        void queryClient.invalidateQueries({ queryKey: ['me'] });
        const accepted = confirmation ? await confirmation : true;
        if (accepted) {
          options?.onSeat?.(data.entry?.seatId, () =>
            connectionRef.current === conn && currentUserRef.current?.id === user.id,
          );
        }
        return accepted;
      } catch (error) {
        if (isCurrent()) {
          const refusal = error as HttpError;
          if (requestId && isUncertainEntry(refusal)) pending.cancel();
          setEntryErrorCode(refusal.code);
          setErrorMessage(errorText(error));
          void queryClient.invalidateQueries({ queryKey: ['rooms', 'preview'] });
        }
        return false;
      } finally {
        clearTimeout(timeout);
        if (pendingEntryRef.current === pending) pendingEntryRef.current = null;
        if (joinAttemptIdRef.current === myJoinId) {
          setIsJoiningRoom(null);
        }
      }
    },
    [abortOlderFetch, cleanupStay, queryClient],
  );

  const leaveCurrentRoom = useCallback(async (options?: { stayOnPage?: boolean }): Promise<void> => {
    if (leavePromiseRef.current) return leavePromiseRef.current;
    cancelPendingJoin();

    const activeRoomId = stateRef.current.room?.id ?? null;
    const activeSessionId = stateRef.current.sessionId;
    const wasLurking = stateRef.current.isLurking;
    const conn = connectionRef.current;
    const sock = conn?.getActiveSocket();
    const ownedStay = ownedStayRef.current;
    if (ownedStay?.modern && conn && activeRoomId) {
      const account = currentUserRef.current?.id;
      setIsLeaving(true);
      const leaving = (async () => {
        const ack = await conn.leave(activeRoomId, activeSessionId);
        const result = ack.ok ? ack.data as RoomLeaveResult | undefined : undefined;
        let message: string = ROOM_MESSAGES.LEFT_ROOM;
        if (result?.state === 'still_seated') message = 'Still seated in another tab.';
        if (result?.state === 'still_watching') message = 'Still watching in another tab.';
        if (!result) {
          message = 'Leave could not be confirmed.';
          if (ownedStay.requestId) {
            const status = await getRoomEntry(ownedStay.requestId).catch(() => null);
            if (status?.entry.state === 'released') message = ROOM_MESSAGES.LEFT_ROOM;
          }
        }
        if (currentUserRef.current?.id !== account || connectionRef.current !== conn) return;
        cleanupStay();
        dispatch({ type: 'STAY_ENDED', statusText: message });
        if (message !== ROOM_MESSAGES.LEFT_ROOM) toast(message);
        void queryClient.invalidateQueries({ queryKey: ['rooms'] });
        void queryClient.invalidateQueries({ queryKey: ['me'] });
        void queryClient.invalidateQueries({ queryKey: ['sessions'] });
        if (!options?.stayOnPage) onStayEndedRef.current?.({ sessionId: activeSessionId, cause: 'left', isLurking: wasLurking });
      })().finally(() => {
        if (leavePromiseRef.current === leaving) {
          leavePromiseRef.current = null;
          setIsLeaving(false);
        }
      });
      leavePromiseRef.current = leaving;
      return leaving;
    }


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
    if (!options?.stayOnPage) onStayEndedRef.current?.({
      sessionId: activeSessionId,
      cause: 'left',
      isLurking: wasLurking,
    });

    if (leavePromise) {
      await leavePromise;
    }
  }, [cancelPendingJoin, cleanupStay, queryClient]);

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

  const joinCall = useCallback(async () => {
    setCameraSlotFullDismissed(false);
    await mediaClientRef.current?.joinCall({ userGesture: true });
  }, []);

  const cancelJoinCall = useCallback(async () => {
    setCameraSlotFullDismissed(false);
    await mediaClientRef.current?.leaveCall();
  }, []);

  const leaveCall = useCallback(async () => {
    setCameraSlotFullDismissed(false);
    await mediaClientRef.current?.leaveCall();
  }, []);

  const playCallAudio = useCallback(async () => {
    await mediaClientRef.current?.resumeAudio({ userGesture: true });
  }, []);

  const toggleCallMic = useCallback(async (next: boolean) => {
    const c = mediaClientRef.current;
    if (!c) return;
    if (next) {
      await c.enableMic({ userGesture: true });
    } else {
      await c.cancelPendingSource('microphone');
    }
  }, []);

  const previewCamera = useCallback(async () => {
    setCameraSlotFullDismissed(false);
    await mediaClientRef.current?.previewCamera({ userGesture: true });
  }, []);

  const cancelCameraPreview = useCallback(() => {
    setCameraSlotFullDismissed(false);
    mediaClientRef.current?.cancelCameraPreview();
  }, []);

  const shareCamera = useCallback(async () => {
    setCameraSlotFullDismissed(false);
    await mediaClientRef.current?.shareCamera({ userGesture: true });
  }, []);

  const stopCamera = useCallback(async () => {
    setCameraSlotFullDismissed(false);
    await mediaClientRef.current?.cancelPendingSource('camera');
  }, []);

  const startScreenShare = useCallback(async () => {
    await mediaClientRef.current?.startScreenShare({ userGesture: true });
  }, []);

  const stopScreenShare = useCallback(async () => {
    await mediaClientRef.current?.cancelPendingSource('screen_share');
  }, []);

  const dismissCameraSlotFull = useCallback(() => {
    setCameraSlotFullDismissed(true);
  }, []);

  const setPreviewLocked = useCallback(async (locked: boolean) => {
    const s = stateRef.current;
    const conn = connectionRef.current;
    if (!s.room || !conn) return;
    const res = await conn.send('room:preview:set', {
      roomId: s.room.id,
      requestId: globalThis.crypto.randomUUID().toLowerCase(),
      enabled: !locked,
    });
    if (res.ok && 'data' in res && res.data) {
      const data = res.data as PreviewState;
      dispatch({
        type: 'EVENT_PREVIEW',
        payload: {
          roomId: s.room.id,
          enabled: data.enabled,
          revision: data.revision,
          pending: data.pending,
        },
      });
    }
  }, []);

  const enterDeepFocus = useCallback(async () => {
    await leaveCall();
    setIsDeepFocus(true);
  }, [leaveCall]);

  const exitDeepFocus = useCallback(() => {
    setIsDeepFocus(false);
  }, []);

  const setVisibleRemoteUsers = useCallback(
    (userIds: readonly string[]) => {
      client?.setVisibleRemoteUsers(userIds);
    },
    [client],
  );

  const bindLocalVideo = useCallback((_el: HTMLVideoElement | null) => {}, []);

  const participants: RoomParticipant[] = useMemo(
    () =>
      others.map((p) => ({
        ...p,
        stream: null,
      })),
    [others],
  );

  const isMicOn = callState.sources.microphone.status === 'active';
  const isCameraOn = callState.sources.camera.status === 'active';
  const hasLocalStream = Boolean(callState.localCameraTrack);

  const toggleMic = useCallback(() => {
    void toggleCallMic(!isMicOn);
  }, [isMicOn, toggleCallMic]);

  const toggleCamera = useCallback(() => {
    if (isCameraOn) {
      void stopCamera();
    } else {
      void previewCamera();
    }
  }, [isCameraOn, previewCamera, stopCamera]);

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
    seating: state.seating,
    statusLog: state.statusLog,
    viewerCount: state.viewerCount,
    previewEnabled: state.previewEnabled,
    previewPending: state.previewPending,
    watchers: isHost ? state.watchers : [],
    isDeepFocus,
    isOlderTab,
    focusEnabled: focus.enabled,
    setFocusEnabled: focus.setEnabled,
    focusFolded: focus.folded,
    focusHolding: focus.holding,
    openPanel: focus.openPanel,
    errorMessage,
    entryErrorCode,
    setErrorMessage,
    isJoiningRoom,
    isLeaving,
    isClosingRoom,
    callState,
    joinCall,
    cancelJoinCall,
    leaveCall,
    playCallAudio,
    toggleCallMic,
    previewCamera,
    cancelCameraPreview,
    shareCamera,
    stopCamera,
    startScreenShare,
    stopScreenShare,
    dismissCameraSlotFull,
    setPreviewLocked,
    enterDeepFocus,
    exitDeepFocus,
    setVisibleRemoteUsers,
    isMicOn,
    isCameraOn,
    hasLocalStream,
    bindLocalVideo,
    toggleMic: isOlderTab ? ignore : toggleMic,
    toggleCamera: isOlderTab ? ignore : toggleCamera,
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
