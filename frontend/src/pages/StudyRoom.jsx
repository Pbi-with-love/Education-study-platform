import React, { useEffect, useRef, useState } from 'react';
import {
  BrainCircuit,
  Clock3,
  CircleX,
  Lock,
  Mic,
  MicOff,
  Monitor,
  Plus,
  Radio,
  Send,
  Sparkles,
  Users,
  Video,
  VideoOff,
  MessageSquare,
  History,
  BookOpen,
  LoaderCircle,
  Eye,
  ChevronRight,
  HelpCircle,
  Trophy,
  Timer,
  Play,
  Pause,
  StopCircle,
} from 'lucide-react';
import { createRoom, getLastSession, getRoomLobby, joinRoom, leaveRoom } from '../services/roomService';
import { disconnectSocket, getSocket } from '../lib/socket';

const initialCreateForm = { title: '', topic: '', description: '' };

const QUIZ_QUESTIONS = [
  {
    q: 'What was the most important concept discussed today?',
    options: ['Time Complexity', 'Space Complexity', 'Algorithm Design', 'Data Structures'],
  },
  {
    q: 'Rate your confidence level after this session:',
    options: ['Much more confident', 'Slightly better', 'Still confused', 'Need more practice'],
  },
  {
    q: 'What will you practice next?',
    options: ['More problems', 'Read theory', 'Try implementation', 'Review notes'],
  },
];

const rtcConfig = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

const PHASES = ['PROBLEM', 'DISCUSSION', 'SOLUTION'];
const PHASE_COLORS = {
  PROBLEM: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  DISCUSSION: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  SOLUTION: 'bg-green-500/20 text-green-300 border-green-500/30',
};
const PHASE_DESCRIPTIONS = {
  PROBLEM: 'Read the problem carefully before discussing.',
  DISCUSSION: 'Chat and reactions are now open.',
  SOLUTION: 'Submit your answers and vote on approaches.',
};

const STATUS_CONFIG = {
  coding: { icon: '⌨', label: 'Coding', cls: 'bg-yellow-500/20 text-yellow-200 ring-1 ring-yellow-500/40' },
  reading: { icon: '📖', label: 'Reading', cls: 'bg-blue-500/20 text-blue-200 ring-1 ring-blue-500/40' },
  stuck: { icon: '🆘', label: 'Stuck', cls: 'bg-red-500/20 text-red-200 ring-1 ring-red-500/40' },
};

function formatTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatPomodoroTime(state) {
  if (!state) return '00:00';
  let ms;
  if (state.status === 'paused') {
    ms = Math.max(0, state.remainingMs || 0);
  } else {
    ms = Math.max(0, (state.endsAt || 0) - Date.now());
  }
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function VideoTile({ label, subtitle, stream, muted = false, isCameraOn = true, avatarUrl, status }) {
  const videoRef = useRef(null);

  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.srcObject = stream || null;
  }, [stream]);

  const statusCfg = STATUS_CONFIG[status] || STATUS_CONFIG.reading;

  return (
    <div className="glass rounded-[28px] overflow-hidden relative min-h-[220px]">
      <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 via-transparent to-purple-500/10 pointer-events-none" />
      {stream && isCameraOn ? (
        <video ref={videoRef} autoPlay playsInline muted={muted} className="w-full h-full object-cover bg-black/40" />
      ) : (
        <div className="h-full min-h-[220px] flex flex-col items-center justify-center gap-4 bg-[radial-gradient(circle_at_top,_rgba(96,165,250,0.16),_transparent_35%)]">
          <div className="w-20 h-20 rounded-full overflow-hidden border border-white/10 bg-white/5">
            <img src={avatarUrl} alt={label} className="w-full h-full object-cover" />
          </div>
          <div className="text-center">
            <p className="font-semibold">{label}</p>
            <p className="text-xs text-white/45">{subtitle}</p>
          </div>
        </div>
      )}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-3 rounded-2xl bg-black/45 border border-white/10 px-3 py-2 backdrop-blur-md">
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{label}</p>
          <p className="text-[11px] text-white/55 truncate">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded-full text-[10px] ${statusCfg.cls}`}>{statusCfg.icon} {statusCfg.label}</span>
          <div className={`w-2.5 h-2.5 rounded-full ${stream ? 'bg-green-400' : 'bg-white/20'}`} />
        </div>
      </div>
    </div>
  );
}

const StudyRoom = ({ currentUser, onRequireLogin }) => {
  // Lobby state
  const [activeTab, setActiveTab] = useState('video'); // mobile nav
  const [lobby, setLobby] = useState({ publicRooms: [], history: [] });
  const [lastSession, setLastSession] = useState(null);
  const [lurkModeRoomId, setLurkModeRoomId] = useState(null);
  const [createForm, setCreateForm] = useState(initialCreateForm);
  const [isLobbyLoading, setIsLobbyLoading] = useState(false);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [isJoiningRoom, setIsJoiningRoom] = useState(null); // roomId or null
  const [errorMessage, setErrorMessage] = useState('');
  const [roomStatusMessage, setRoomStatusMessage] = useState('Choose a room from your history or create a fresh session.');

  // Active room state
  const [currentRoom, setCurrentRoom] = useState(null);
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const [isLurking, setIsLurking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [participants, setParticipants] = useState([]);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isClosingRoom, setIsClosingRoom] = useState(false);

  // Phase system
  const [roomPhase, setRoomPhase] = useState('PROBLEM');

  // Presence status
  const [myStatus, setMyStatus] = useState('reading');

  // Pomodoro
  const [pomodoroState, setPomodoroState] = useState(null);
  const [, setPomodoroTick] = useState(0); // force re-render for countdown
  const [showPomodoroMenu, setShowPomodoroMenu] = useState(false);

  // Reactions: { messageId: [{ reaction, userId, username }] }
  const [reactions, setReactions] = useState({});

  // Questions
  const [questions, setQuestions] = useState([]);
  const [questionInput, setQuestionInput] = useState('');
  const [isAnonymousQ, setIsAnonymousQ] = useState(false);
  const [centerTab, setCenterTab] = useState('video'); // 'video' | 'questions' | 'room-ai' | 'my-ai'
  const [roomAiMessages, setRoomAiMessages] = useState([]);
  const [privateAiMessages, setPrivateAiMessages] = useState([]);
  const [roomAiInput, setRoomAiInput] = useState('');
  const [privateAiInput, setPrivateAiInput] = useState('');
  const roomAiEndRef = useRef(null);
  const privateAiEndRef = useRef(null);

  // Achievement toast
  const [achievementToast, setAchievementToast] = useState(null);

  // Post-session quiz
  const [showQuizModal, setShowQuizModal] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  // Chat context tag
  const [chatContext, setChatContext] = useState('💬');

  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const socketRef = useRef(null);
  const peersRef = useRef(new Map());
  const roomRef = useRef(null);
  const sessionRef = useRef(null);
  const joinedRef = useRef(false);
  const selfSocketIdRef = useRef(null);
  const messagesEndRef = useRef(null);

  const isHost = currentRoom && currentUser && currentRoom.hostUserId === currentUser.id;

  useEffect(() => { roomRef.current = currentRoom; }, [currentRoom]);
  useEffect(() => { sessionRef.current = currentSessionId; }, [currentSessionId]);

  // Use ref callback on video element instead — see localVideoRefCallback below

  useEffect(() => {
    if (currentUser) loadLobby();
  }, [currentUser]);

  useEffect(() => {
    return () => {
      teardownRealtime();
      stopLocalStream();
      disconnectSocket();
    };
  }, []);

  // Auto-scroll chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Auto-scroll AI panels
  useEffect(() => {
    if (centerTab === 'room-ai') roomAiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (centerTab === 'my-ai') privateAiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomAiMessages, privateAiMessages, centerTab]);

  // Pomodoro tick (re-render every second when running)
  useEffect(() => {
    if (!pomodoroState || pomodoroState.status !== 'running') return;
    const interval = setInterval(() => setPomodoroTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [pomodoroState]);

  async function loadLobby() {
    setIsLobbyLoading(true);
    try {
      const [lobbyData, lastSessionData] = await Promise.allSettled([
        getRoomLobby(),
        getLastSession(),
      ]);

      if (lobbyData.status === 'fulfilled') {
        setLobby({
          publicRooms: lobbyData.value.publicRooms || [],
          history: lobbyData.value.history || [],
        });
      }
      if (lastSessionData.status === 'fulfilled' && lastSessionData.value.room) {
        setLastSession(lastSessionData.value.room);
      }
    } catch (error) {
      setErrorMessage(error.message || 'Unable to load room lobby.');
    } finally {
      setIsLobbyLoading(false);
    }
  }

  function stopLocalStream() {
    if (!localStreamRef.current) return;
    localStreamRef.current.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
  }

  function teardownRealtime() {
    peersRef.current.forEach((pc) => {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.close();
    });
    peersRef.current.clear();

    if (socketRef.current) {
      [
        'room:joined', 'room:user-joined', 'room:user-left', 'room:presence',
        'participant:media', 'participant:status', 'room:closed', 'room:close:error',
        'chat:new', 'webrtc:offer', 'webrtc:answer', 'webrtc:ice-candidate',
        'room:phase:changed', 'pomodoro:sync', 'pomodoro:ended',
        'reaction:new', 'reaction:removed', 'question:new', 'question:upvoted',
        'ai:room:new', 'ai:private:new',
      ].forEach((ev) => socketRef.current.off(ev));
    }

    setParticipants([]);
    setRoomAiMessages([]);
    setPrivateAiMessages([]);
    joinedRef.current = false;
  }

  function syncParticipants(next) {
    setParticipants((current) =>
      (next || [])
        .filter((p) => p.socketId !== selfSocketIdRef.current)
        .map((p) => {
          const existing = current.find((c) => c.socketId === p.socketId);
          return { ...p, stream: existing?.stream || null };
        }),
    );
  }

  function upsertParticipant(p) {
    if (p.socketId === selfSocketIdRef.current) return;
    setParticipants((current) => {
      const idx = current.findIndex((c) => c.socketId === p.socketId);
      if (idx >= 0) {
        const updated = [...current];
        updated[idx] = { ...updated[idx], ...p, stream: updated[idx].stream || null };
        return updated;
      }
      return [...current, { ...p, stream: null }];
    });
  }

  function removeParticipant(socketId) {
    setParticipants((current) => current.filter((p) => p.socketId !== socketId));
    const peer = peersRef.current.get(socketId);
    if (peer) { peer.close(); peersRef.current.delete(socketId); }
  }

  function createPeerConnection(targetSocketId) {
    if (peersRef.current.has(targetSocketId)) return peersRef.current.get(targetSocketId);

    const socket = socketRef.current;
    const pc = new RTCPeerConnection(rtcConfig);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current));
    }

    pc.onicecandidate = (event) => {
      if (!event.candidate || !roomRef.current) return;
      socket.emit('webrtc:ice-candidate', {
        roomId: roomRef.current.id,
        targetSocketId,
        candidate: event.candidate,
      });
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      setParticipants((current) =>
        current.map((p) => p.socketId === targetSocketId ? { ...p, stream } : p),
      );
    };

    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
        removeParticipant(targetSocketId);
      }
    };

    peersRef.current.set(targetSocketId, pc);
    return pc;
  }

  async function initiateOffer(targetSocketId) {
    const pc = createPeerConnection(targetSocketId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socketRef.current.emit('webrtc:offer', {
      roomId: roomRef.current.id,
      targetSocketId,
      description: offer,
    });
  }

  function bindSocketEvents(socket) {
    [
      'room:joined', 'room:user-joined', 'room:user-left', 'room:presence',
      'participant:media', 'participant:status', 'room:closed', 'room:close:error',
      'chat:new', 'webrtc:offer', 'webrtc:answer', 'webrtc:ice-candidate',
      'room:phase:changed', 'pomodoro:sync', 'pomodoro:ended',
      'reaction:new', 'reaction:removed', 'question:new', 'question:upvoted',
      'ai:room:new', 'ai:private:new',
    ].forEach((ev) => socket.off(ev));

    socket.on('room:joined', async ({ participants: existing, selfSocketId, phase, pomodoroState: timer, questions: qs }) => {
      joinedRef.current = true;
      selfSocketIdRef.current = selfSocketId;
      syncParticipants(existing || []);
      if (phase) setRoomPhase(phase);
      if (timer) setPomodoroState(timer);
      if (qs) setQuestions(qs);
      setRoomStatusMessage('Connected live. Voice, camera, and chat are now active.');
      for (const p of existing || []) {
        await initiateOffer(p.socketId);
      }
    });

    socket.on('room:user-joined', ({ participant }) => {
      upsertParticipant(participant);
      setRoomStatusMessage(`${participant.displayName || participant.username} joined the room.`);
    });

    socket.on('room:user-left', ({ socketId }) => removeParticipant(socketId));

    socket.on('room:presence', ({ participants: next }) => syncParticipants(next || []));

    socket.on('participant:media', ({ participant }) => upsertParticipant(participant));

    socket.on('participant:status', ({ socketId, status }) => {
      setParticipants((current) =>
        current.map((p) => p.socketId === socketId ? { ...p, status } : p),
      );
    });

    socket.on('room:phase:changed', ({ phase }) => {
      setRoomPhase(phase);
      setRoomStatusMessage(`Phase changed to ${phase}.`);
    });

    socket.on('pomodoro:sync', (data) => setPomodoroState(data));

    socket.on('pomodoro:ended', () => {
      setPomodoroState(null);
      setRoomStatusMessage('Pomodoro session ended.');
    });

    socket.on('reaction:new', ({ messageId, reaction, userId, username }) => {
      setReactions((r) => ({
        ...r,
        [messageId]: [...(r[messageId] || []), { reaction, userId, username }],
      }));
    });

    socket.on('reaction:removed', ({ messageId, reaction, userId }) => {
      setReactions((r) => ({
        ...r,
        [messageId]: (r[messageId] || []).filter(
          (rx) => !(rx.reaction === reaction && rx.userId === userId),
        ),
      }));
    });

    socket.on('question:new', (q) => setQuestions((prev) => [...prev, q]));

    socket.on('question:upvoted', ({ questionId, voteCount }) => {
      setQuestions((prev) =>
        prev.map((q) => q.id === questionId ? { ...q, voteCount } : q),
      );
    });

    socket.on('ai:room:new', (msg) => setRoomAiMessages((prev) => [...prev, msg]));
    socket.on('ai:private:new', (msg) => setPrivateAiMessages((prev) => [...prev, msg]));

    socket.on('room:closed', async ({ message }) => {
      teardownRealtime();
      stopLocalStream();
      disconnectSocket();
      setCurrentRoom(null);
      setCurrentSessionId(null);
      setMessages([]);
      setReactions({});
      setQuestions([]);
      setPomodoroState(null);
      setIsClosingRoom(false);
      setRoomStatusMessage(message || 'The room has been closed by the host.');
      await loadLobby();
    });

    socket.on('room:close:error', ({ message }) => {
      setIsClosingRoom(false);
      setErrorMessage(message || 'Unable to close room.');
    });

    socket.on('chat:new', (message) => {
      setMessages((current) => [...current, message]);
    });

    socket.on('webrtc:offer', async ({ sourceSocketId, description }) => {
      const pc = createPeerConnection(sourceSocketId);
      await pc.setRemoteDescription(new RTCSessionDescription(description));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('webrtc:answer', {
        roomId: roomRef.current.id,
        targetSocketId: sourceSocketId,
        description: answer,
      });
    });

    socket.on('webrtc:answer', async ({ sourceSocketId, description }) => {
      const pc = peersRef.current.get(sourceSocketId);
      if (pc) await pc.setRemoteDescription(new RTCSessionDescription(description));
    });

    socket.on('webrtc:ice-candidate', async ({ sourceSocketId, candidate }) => {
      const pc = createPeerConnection(sourceSocketId);
      if (candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
    });
  }

  async function prepareLocalMedia() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      setIsMicOn(true);
      setIsCameraOn(true);
      return { stream, isMicOn: true, isCameraOn: true };
    } catch (_) {
      setErrorMessage('Camera/mic permission denied. You can still join but media will be off.');
      setIsMicOn(false);
      setIsCameraOn(false);
      return { stream: null, isMicOn: false, isCameraOn: false };
    }
  }

  async function enterRoom(roomId, lurk = false) {
    if (!currentUser) { onRequireLogin?.(); return; }

    setIsJoiningRoom(roomId);
    setErrorMessage('');

    try {
      const data = await joinRoom(roomId);
      teardownRealtime();

      let media = { stream: null, isMicOn: false, isCameraOn: false };
      if (!lurk) {
        media = await prepareLocalMedia();
      }

      const socket = getSocket();
      socketRef.current = socket;
      bindSocketEvents(socket);

      setCurrentRoom(data.room);
      setCurrentSessionId(data.sessionId);
      const allMessages = data.messages || [];
      setMessages(allMessages.filter((m) => m.messageType !== 'ai'));
      setRoomAiMessages(allMessages.filter((m) => m.messageType === 'ai'));
      setPrivateAiMessages([]);
      setParticipants([]);
      setReactions({});
      setQuestions([]);
      setRoomPhase('PROBLEM');
      setPomodoroState(null);
      setIsLurking(lurk);
      setActiveTab('video');
      setLurkModeRoomId(null);

      socket.emit('room:join', {
        roomId: data.room.id,
        sessionId: data.sessionId,
        mediaState: { isMicOn: media.isMicOn, isCameraOn: media.isCameraOn },
        lurk,
      });

      if (data.unlockedAchievement) {
        setAchievementToast(data.unlockedAchievement);
        setTimeout(() => setAchievementToast(null), 6000);
      }
    } catch (error) {
      setErrorMessage(error.message || 'Unable to join room.');
    } finally {
      setIsJoiningRoom(null);
    }
  }

  async function handleCreateRoom(event) {
    event.preventDefault();
    if (!createForm.title.trim()) { setErrorMessage('Please add a room title.'); return; }

    setIsCreatingRoom(true);
    setErrorMessage('');

    try {
      const data = await createRoom(createForm);
      setCreateForm(initialCreateForm);
      await loadLobby();
      await enterRoom(data.room.id);
    } catch (error) {
      setErrorMessage(error.message || 'Unable to create room.');
    } finally {
      setIsCreatingRoom(false);
    }
  }

  function handleLeaveRoom() {
    // Show quiz modal before actually leaving
    setQuizAnswers({});
    setQuizSubmitted(false);
    setShowQuizModal(true);
  }

  async function doActualLeave() {
    setShowQuizModal(false);
    const roomId = roomRef.current?.id;
    const sessionId = sessionRef.current;

    try {
      if (socketRef.current && roomId) {
        socketRef.current.emit('room:leave', { roomId, sessionId });
      }
      if (roomId && sessionId && !isLurking) {
        await leaveRoom(roomId, sessionId);
      }
    } catch (_) {}

    teardownRealtime();
    stopLocalStream();
    disconnectSocket();
    setCurrentRoom(null);
    setCurrentSessionId(null);
    setMessages([]);
    setReactions({});
    setQuestions([]);
    setPomodoroState(null);
    setIsLurking(false);
    setRoomStatusMessage('You left the room. Pick up another session whenever you are ready.');
    await loadLobby();
  }

  function handleQuizSubmit() {
    setQuizSubmitted(true);
    setTimeout(() => doActualLeave(), 1200);
  }

  function handleQuizSkip() {
    doActualLeave();
  }

  async function handleCloseRoom() {
    if (!socketRef.current || !roomRef.current || !isHost) return;
    setIsClosingRoom(true);
    setErrorMessage('');
    socketRef.current.emit('room:close', { roomId: roomRef.current.id });
  }

  function toggleMic() {
    const next = !isMicOn;
    setIsMicOn(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = next; });
    if (socketRef.current && roomRef.current) {
      socketRef.current.emit('participant:media', { roomId: roomRef.current.id, isMicOn: next, isCameraOn });
    }
  }

  function toggleCamera() {
    const next = !isCameraOn;
    setIsCameraOn(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = next; });
    if (socketRef.current && roomRef.current) {
      socketRef.current.emit('participant:media', { roomId: roomRef.current.id, isMicOn, isCameraOn: next });
    }
  }

  const CHAT_CONTEXTS = [
    { emoji: '💬', label: 'Chat' },
    { emoji: '❓', label: 'Question' },
    { emoji: '💡', label: 'Insight' },
    { emoji: '🆘', label: 'Help' },
  ];

  function handleSendMessage(event) {
    event.preventDefault();
    const body = chatInput.trim();
    if (!body || !socketRef.current || !roomRef.current || !sessionRef.current) return;
    const prefixed = chatContext === '💬' ? body : `${chatContext} ${body}`;
    socketRef.current.emit('chat:send', { roomId: roomRef.current.id, sessionId: sessionRef.current, body: prefixed });
    setChatInput('');
  }

  function handleRoomAiSend(event) {
    event.preventDefault();
    const body = roomAiInput.trim();
    if (!body || !socketRef.current || !roomRef.current || !sessionRef.current) return;
    socketRef.current.emit('ai:room:ask', { roomId: roomRef.current.id, sessionId: sessionRef.current, body });
    setRoomAiInput('');
  }

  function handlePrivateAiSend(event) {
    event.preventDefault();
    const body = privateAiInput.trim();
    if (!body || !socketRef.current) return;
    // Show user's message locally immediately
    setPrivateAiMessages((prev) => [...prev, {
      id: `local-${Date.now()}`,
      body,
      createdAt: new Date().toISOString(),
      isQuestion: true,
      senderName: currentUser.displayName || currentUser.username,
      senderAvatarUrl: currentUser.avatarUrl,
    }]);
    socketRef.current.emit('ai:private:ask', { body });
    setPrivateAiInput('');
  }

  function handleSetPhase(phase) {
    if (!socketRef.current || !roomRef.current) return;
    socketRef.current.emit('room:phase:set', { roomId: roomRef.current.id, phase });
  }

  function handleSetStatus(status) {
    setMyStatus(status);
    if (socketRef.current && roomRef.current) {
      socketRef.current.emit('participant:status', { roomId: roomRef.current.id, status });
    }
  }

  function handleStartPomodoro(cycleType, durationMinutes) {
    if (!socketRef.current || !roomRef.current) return;
    socketRef.current.emit('pomodoro:start', {
      roomId: roomRef.current.id,
      sessionId: currentSessionId,
      cycleType,
      durationMinutes,
    });
    setShowPomodoroMenu(false);
  }

  function handlePomodoroToggle() {
    if (!socketRef.current || !roomRef.current || !pomodoroState) return;
    if (pomodoroState.status === 'running') {
      socketRef.current.emit('pomodoro:pause', { roomId: roomRef.current.id });
    } else {
      socketRef.current.emit('pomodoro:resume', { roomId: roomRef.current.id });
    }
  }

  function handlePomodoroCancel() {
    if (!socketRef.current || !roomRef.current) return;
    socketRef.current.emit('pomodoro:cancel', { roomId: roomRef.current.id });
  }

  function handleReaction(messageId, reaction) {
    if (!socketRef.current || !roomRef.current) return;
    const myReaction = (reactions[messageId] || []).find(
      (r) => r.reaction === reaction && r.userId === currentUser.id,
    );
    socketRef.current.emit(myReaction ? 'reaction:remove' : 'reaction:send', {
      roomId: roomRef.current.id,
      messageId,
      reaction,
    });
  }

  function handleSubmitQuestion(e) {
    e.preventDefault();
    const body = questionInput.trim();
    if (!body || !socketRef.current || !roomRef.current) return;
    socketRef.current.emit('question:ask', { roomId: roomRef.current.id, body, isAnonymous: isAnonymousQ });
    setQuestionInput('');
  }

  function handleUpvoteQuestion(questionId) {
    if (!socketRef.current || !roomRef.current) return;
    socketRef.current.emit('question:upvote', { roomId: roomRef.current.id, questionId });
  }

  // ─── Not logged in ─────────────────────────────────────────────────────────
  if (!currentUser) {
    return (
      <div className="min-h-[calc(100vh-80px)] p-4 md:p-8">
        <div className="glass rounded-[32px] p-8 md:p-12 max-w-4xl mx-auto text-center">
          <p className="text-xs uppercase tracking-[0.3em] text-blue-400 mb-4">Study Rooms</p>
          <h2 className="text-4xl md:text-5xl font-display font-bold mb-4">Login to enter live collaboration</h2>
          <p className="text-white/45 max-w-2xl mx-auto mb-8">
            Sign in to join or create study rooms with realtime chat, voice, camera, and AI-powered assistance.
          </p>
          <button
            onClick={onRequireLogin}
            className="px-8 py-3.5 rounded-full bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors"
          >
            Open login
          </button>
        </div>
      </div>
    );
  }

  // ─── Lobby ─────────────────────────────────────────────────────────────────
  if (!currentRoom) {
    return (
      <div className="min-h-[calc(100vh-80px)] p-4 md:p-8 pb-24 md:pb-8">
        <div className="flex flex-col xl:flex-row gap-6 md:gap-8">

          {/* Create room panel */}
          <section className="xl:w-[420px] glass rounded-[32px] p-6 md:p-8 h-fit">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/15 flex items-center justify-center">
                <Plus size={20} className="text-blue-400" />
              </div>
              <div>
                <h2 className="text-2xl font-display font-bold">Create a new room</h2>
                <p className="text-sm text-white/45">Start a focused learning session.</p>
              </div>
            </div>

            <form onSubmit={handleCreateRoom} className="space-y-4">
              <label className="block">
                <span className="text-xs uppercase tracking-[0.24em] text-white/45">Room title</span>
                <input
                  value={createForm.title}
                  onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="DSA - Graph Sprint"
                  className="mt-2 w-full rounded-2xl bg-white/5 border border-white/10 px-4 py-3.5 focus:outline-none focus:border-blue-500/50 transition-all"
                />
              </label>
              <label className="block">
                <span className="text-xs uppercase tracking-[0.24em] text-white/45">Topic</span>
                <input
                  value={createForm.topic}
                  onChange={(e) => setCreateForm((f) => ({ ...f, topic: e.target.value }))}
                  placeholder="Algorithms"
                  className="mt-2 w-full rounded-2xl bg-white/5 border border-white/10 px-4 py-3.5 focus:outline-none focus:border-blue-500/50 transition-all"
                />
              </label>
              <label className="block">
                <span className="text-xs uppercase tracking-[0.24em] text-white/45">Description</span>
                <textarea
                  value={createForm.description}
                  onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                  rows={3}
                  placeholder="Quiet focus room with live code discussion during breaks."
                  className="mt-2 w-full rounded-2xl bg-white/5 border border-white/10 px-4 py-3.5 focus:outline-none focus:border-blue-500/50 transition-all resize-none"
                />
              </label>
              <button
                type="submit"
                disabled={isCreatingRoom}
                className="w-full rounded-2xl bg-[#B5B5FF] text-black py-3.5 font-semibold hover:bg-[#A5A5FF] transition-colors disabled:opacity-60"
              >
                {isCreatingRoom ? 'Creating room...' : 'Create room and enter'}
              </button>
            </form>

            <div className="mt-6 glass-dark rounded-[24px] p-5">
              <div className="flex items-center gap-2 mb-3">
                <BrainCircuit size={18} className="text-blue-400" />
                <p className="font-semibold">Room status</p>
              </div>
              <p className="text-sm text-white/55">{roomStatusMessage}</p>
              {errorMessage && <p className="text-sm text-red-200 mt-3">{errorMessage}</p>}
            </div>
          </section>

          {/* Room lists */}
          <section className="flex-1 space-y-6 md:space-y-8">

            {/* Smart rejoin */}
            {lastSession && (
              <div className="glass rounded-[32px] p-6 border border-blue-500/25">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs uppercase tracking-[0.28em] text-blue-400 mb-1">Continue where you left off</p>
                    <p className="font-semibold text-lg">{lastSession.title}</p>
                    <p className="text-sm text-white/40 mt-0.5">
                      {lastSession.topic && <span>{lastSession.topic} · </span>}
                      Hosted by {lastSession.hostName || 'Nexus member'}
                    </p>
                  </div>
                  <button
                    onClick={() => enterRoom(lastSession.id)}
                    disabled={isJoiningRoom === lastSession.id}
                    className="shrink-0 px-5 py-2.5 rounded-xl bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors disabled:opacity-60 flex items-center gap-2"
                  >
                    <ChevronRight size={16} />
                    Rejoin
                  </button>
                </div>
              </div>
            )}

            {/* History */}
            <div className="glass rounded-[32px] p-6 md:p-8">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                  <p className="text-xs uppercase tracking-[0.28em] text-blue-400 mb-2">History</p>
                  <h3 className="text-2xl font-display font-bold">Jump back into recent rooms</h3>
                </div>
                <button
                  onClick={loadLobby}
                  className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-sm font-medium hover:bg-white/10 transition-colors w-fit"
                >
                  {isLobbyLoading ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>

              {isLobbyLoading ? (
                <div className="py-12 flex items-center justify-center text-white/50">
                  <LoaderCircle className="animate-spin mr-3" size={18} />
                  Loading lobby...
                </div>
              ) : lobby.history.length > 0 ? (
                <div className="grid md:grid-cols-2 gap-4">
                  {lobby.history.map((room) => (
                    <div key={room.id} className="glass-dark rounded-[24px] p-5 border border-white/8">
                      <div className="flex items-start justify-between gap-4 mb-4">
                        <div>
                          <p className="text-lg font-semibold">{room.title}</p>
                          <p className="text-sm text-white/45 mt-1">{room.description || 'Pick up where your previous study session left off.'}</p>
                        </div>
                        <History size={18} className="text-white/35 shrink-0" />
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs text-white/45 mb-5">
                        <span className="inline-flex items-center gap-2"><Users size={14} /> {room.participantCount} live</span>
                        <span className="inline-flex items-center gap-2"><Clock3 size={14} /> {room.lastJoinedAt ? formatTime(room.lastJoinedAt) : 'Recently'}</span>
                        <span className="inline-flex items-center gap-2"><BookOpen size={14} /> {room.topic || 'General'}</span>
                      </div>
                      <button
                        onClick={() => enterRoom(room.id)}
                        disabled={isJoiningRoom === room.id}
                        className="px-4 py-2.5 rounded-xl bg-white text-black font-semibold hover:bg-[#B5B5FF] transition-colors disabled:opacity-60"
                      >
                        {isJoiningRoom === room.id ? 'Joining...' : 'Rejoin room'}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-white/45">No room history yet. Create one or join a public room below.</p>
              )}
            </div>

            {/* Public rooms */}
            <div className="glass rounded-[32px] p-6 md:p-8">
              <div className="mb-6">
                <p className="text-xs uppercase tracking-[0.28em] text-blue-400 mb-2">Public Rooms</p>
                <h3 className="text-2xl font-display font-bold">Live rooms available right now</h3>
              </div>

              <div className="space-y-4">
                {lobby.publicRooms.length === 0 && !isLobbyLoading && (
                  <p className="text-white/45">No public rooms right now. Be the first to create one!</p>
                )}
                {lobby.publicRooms.map((room) => (
                  <div key={room.id} className="rounded-[24px] bg-white/[0.03] border border-white/8 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-3 mb-2">
                        <p className="text-lg font-semibold">{room.title}</p>
                        <span className="px-3 py-1 rounded-full bg-blue-500/15 text-blue-300 text-[11px] uppercase tracking-[0.2em]">
                          {room.roomType}
                        </span>
                      </div>
                      <p className="text-sm text-white/45 mb-3">{room.description || 'A live collaborative room waiting for the next participant.'}</p>
                      <div className="flex flex-wrap gap-4 text-xs text-white/45">
                        <span className="inline-flex items-center gap-2"><Radio size={14} /> {room.participantCount} connected</span>
                        <span className="inline-flex items-center gap-2"><BookOpen size={14} /> {room.topic || 'General'}</span>
                        <span className="inline-flex items-center gap-2"><Sparkles size={14} /> {room.hostName || 'Nexus member'}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <label className="flex items-center gap-2 text-xs text-white/40 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          className="rounded"
                          checked={lurkModeRoomId === room.id}
                          onChange={(e) => setLurkModeRoomId(e.target.checked ? room.id : null)}
                        />
                        <Eye size={13} />
                        Lurk
                      </label>
                      <button
                        onClick={() => enterRoom(room.id, lurkModeRoomId === room.id)}
                        disabled={isJoiningRoom === room.id}
                        className="px-5 py-3 rounded-2xl bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors disabled:opacity-60"
                      >
                        {isJoiningRoom === room.id ? 'Joining...' : 'Join room'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // ─── Active Room ────────────────────────────────────────────────────────────
  const chatLocked = roomPhase === 'PROBLEM' && !isLurking;

  return (
    <div className="h-[calc(100vh-80px)] flex flex-col overflow-hidden pb-16 md:pb-0">

      {/* Achievement toast */}
      {achievementToast && (
        <div className="fixed top-6 right-6 z-50 glass rounded-[24px] p-4 border border-yellow-500/30 flex items-center gap-4 shadow-2xl">
          <div className="w-11 h-11 rounded-2xl bg-yellow-500/15 flex items-center justify-center text-xl shrink-0">
            <Trophy size={20} className="text-yellow-400" />
          </div>
          <div>
            <p className="text-[10px] text-yellow-400 uppercase tracking-wider mb-0.5">Achievement unlocked</p>
            <p className="font-semibold text-sm">{achievementToast.name}</p>
            <p className="text-xs text-white/45">{achievementToast.description}</p>
          </div>
        </div>
      )}

      {/* Post-session quiz modal */}
      {showQuizModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="glass rounded-[32px] p-6 md:p-8 max-w-lg w-full border border-white/10 shadow-2xl">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-2xl bg-blue-500/20 flex items-center justify-center">
                <BrainCircuit size={18} className="text-blue-400" />
              </div>
              <div>
                <p className="text-[10px] text-blue-400 uppercase tracking-wider">Session Complete</p>
                <h3 className="font-bold text-lg">Quick Post-Session Check</h3>
              </div>
            </div>

            {quizSubmitted ? (
              <div className="text-center py-6">
                <p className="text-2xl mb-2">🎯</p>
                <p className="font-semibold text-green-400">Great session! Leaving...</p>
              </div>
            ) : (
              <>
                <div className="space-y-5 mb-6">
                  {QUIZ_QUESTIONS.map((q, qi) => (
                    <div key={qi}>
                      <p className="text-sm font-medium mb-3 text-white/80">{q.q}</p>
                      <div className="grid grid-cols-2 gap-2">
                        {q.options.map((opt, oi) => (
                          <button
                            key={oi}
                            onClick={() => setQuizAnswers((prev) => ({ ...prev, [qi]: oi }))}
                            className={`px-3 py-2 rounded-xl text-xs font-medium text-left transition-all border ${
                              quizAnswers[qi] === oi
                                ? 'border-blue-500/60 bg-blue-500/20 text-blue-200'
                                : 'border-white/10 bg-white/5 text-white/60 hover:bg-white/10'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={handleQuizSubmit}
                    disabled={Object.keys(quizAnswers).length < QUIZ_QUESTIONS.length}
                    className="flex-1 py-3 rounded-2xl bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors disabled:opacity-50"
                  >
                    Submit &amp; Leave
                  </button>
                  <button
                    onClick={handleQuizSkip}
                    className="px-5 py-3 rounded-2xl bg-white/5 text-white/60 hover:bg-white/10 transition-colors text-sm"
                  >
                    Skip
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Room header */}
      <div className="shrink-0 glass border-b border-white/10 px-4 md:px-6 py-3 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0 flex items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-0.5">
              <span className={`px-2.5 py-1 rounded-full text-[10px] uppercase tracking-[0.22em] border ${PHASE_COLORS[roomPhase]}`}>
                {roomPhase}
              </span>
              {isLurking && (
                <span className="px-2.5 py-1 rounded-full bg-white/5 text-white/40 text-[10px] uppercase tracking-wider">
                  <Eye size={10} className="inline mr-1" />Lurking
                </span>
              )}
              <span className="text-[11px] text-white/40 hidden md:inline">{currentRoom.topic || 'General study'}</span>
            </div>
            <h3 className="font-semibold truncate">{currentRoom.title}</h3>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Pomodoro display */}
          {pomodoroState && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 text-sm">
              <Timer size={14} className={pomodoroState.cycleType === 'focus' ? 'text-blue-400' : 'text-green-400'} />
              <span className="font-mono font-semibold tabular-nums">{formatPomodoroTime(pomodoroState)}</span>
              <span className="text-white/35 text-[11px] hidden md:inline">{pomodoroState.cycleType}</span>
              {isHost && (
                <button onClick={handlePomodoroToggle} className="text-white/50 hover:text-white/80 transition-colors ml-1">
                  {pomodoroState.status === 'running' ? <Pause size={13} /> : <Play size={13} />}
                </button>
              )}
              {isHost && (
                <button onClick={handlePomodoroCancel} className="text-white/35 hover:text-red-300 transition-colors">
                  <StopCircle size={13} />
                </button>
              )}
            </div>
          )}

          {/* Host pomodoro start */}
          {isHost && !pomodoroState && (
            <div className="relative" style={{ zIndex: 200 }}>
              <button
                onClick={() => setShowPomodoroMenu((v) => !v)}
                className="p-2.5 rounded-xl bg-white/5 text-white/55 hover:bg-white/10 transition-colors"
                title="Start Pomodoro"
              >
                <Timer size={17} />
              </button>
              {showPomodoroMenu && (
                <div className="absolute right-0 top-full mt-2 glass rounded-[20px] p-3 min-w-[180px] border border-white/10 space-y-1" style={{ zIndex: 300 }}>
                  <p className="text-[10px] uppercase tracking-wider text-white/40 px-2 mb-2">Start timer</p>
                  {[['focus', 25, 'Focus (25m)'], ['short_break', 5, 'Short break (5m)'], ['long_break', 15, 'Long break (15m)']].map(([type, mins, label]) => (
                    <button
                      key={type}
                      onClick={() => handleStartPomodoro(type, mins)}
                      className="w-full text-left px-3 py-2 rounded-xl text-sm hover:bg-white/5 transition-colors"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Host phase control */}
          {isHost && (
            <div className="flex gap-1 rounded-xl bg-white/5 p-1">
              {PHASES.map((ph) => (
                <button
                  key={ph}
                  onClick={() => handleSetPhase(ph)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors ${
                    roomPhase === ph ? 'bg-blue-500/30 text-blue-200' : 'text-white/35 hover:text-white/60'
                  }`}
                >
                  {ph}
                </button>
              ))}
            </div>
          )}

          {/* Media controls (hidden when lurking) */}
          {!isLurking && (
            <>
              <button
                onClick={toggleMic}
                className={`p-2.5 rounded-xl transition-colors ${isMicOn ? 'bg-white/5 text-white/75 hover:bg-white/10' : 'bg-red-500/15 text-red-300 hover:bg-red-500/20'}`}
              >
                {isMicOn ? <Mic size={18} /> : <MicOff size={18} />}
              </button>
              <button
                onClick={toggleCamera}
                className={`p-2.5 rounded-xl transition-colors ${isCameraOn ? 'bg-white/5 text-white/75 hover:bg-white/10' : 'bg-red-500/15 text-red-300 hover:bg-red-500/20'}`}
              >
                {isCameraOn ? <Video size={18} /> : <VideoOff size={18} />}
              </button>
              <button className="hidden md:inline-flex p-2.5 rounded-xl bg-white/5 text-white/55 hover:bg-white/10 transition-colors">
                <Monitor size={18} />
              </button>
            </>
          )}

          {isHost && (
            <button
              onClick={handleCloseRoom}
              disabled={isClosingRoom}
              className="px-3 py-2.5 rounded-xl bg-white/5 text-white/70 hover:bg-white/10 transition-colors text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
            >
              <CircleX size={16} />
              <span className="hidden md:inline">{isClosingRoom ? 'Closing...' : 'Close'}</span>
            </button>
          )}
          <button
            onClick={handleLeaveRoom}
            className="px-3 py-2.5 rounded-xl bg-red-500/12 text-red-300 hover:bg-red-500 hover:text-white transition-colors text-sm font-semibold"
          >
            Leave
          </button>
        </div>
      </div>

      {/* Phase info strip */}
      <div className={`shrink-0 px-4 md:px-6 py-2 text-xs flex items-center gap-2 border-b border-white/5 ${PHASE_COLORS[roomPhase]}`}>
        <span className="font-semibold uppercase tracking-wider">{roomPhase}</span>
        <span className="text-white/60">·</span>
        <span className="text-white/60">{PHASE_DESCRIPTIONS[roomPhase]}</span>
      </div>

      {/* Main area */}
      <div className="flex-1 overflow-y-auto grid md:grid-cols-[260px_1fr_360px]">

        {/* Left sidebar: participants */}
        <aside className={`glass border-r border-white/10 overflow-y-auto ${activeTab === 'people' ? 'block' : 'hidden md:block'}`}>
          <div className="p-5 border-b border-white/10">
            <p className="text-sm font-semibold flex items-center gap-2">
              <Users size={17} className="text-blue-400" />
              Participants
            </p>
            <p className="text-xs text-white/45 mt-1">{(isLurking ? 0 : 1) + participants.length} visible in room</p>
          </div>

          <div className="p-4 space-y-3">
            {/* Own card (not shown when lurking) */}
            {!isLurking && (
              <div className="rounded-[22px] bg-white/[0.03] border border-white/8 p-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full overflow-hidden border border-white/10">
                    <img src={currentUser.avatarUrl} alt={currentUser.displayName} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium truncate">{currentUser.displayName || currentUser.username}</p>
                    <p className="text-xs text-white/45">You {isHost && <span className="text-blue-300 ml-1">· Host</span>}</p>
                  </div>
                </div>
                <div className="flex gap-1.5 mt-3">
                  {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
                    <button
                      key={key}
                      onClick={() => handleSetStatus(key)}
                      className={`flex-1 py-2 rounded-lg text-[10px] font-medium transition-all flex flex-col items-center gap-0.5 ${
                        myStatus === key ? cfg.cls : 'bg-white/5 text-white/30 hover:bg-white/10 hover:text-white/55'
                      }`}
                    >
                      <span className="text-sm">{cfg.icon}</span>
                      <span>{cfg.label}</span>
                    </button>
                  ))}
                </div>
                <div className="flex gap-2 mt-2 text-xs text-white/55">
                  <span className={`px-2.5 py-1 rounded-full ${isMicOn ? 'bg-green-500/15 text-green-300' : 'bg-white/5'}`}>{isMicOn ? 'Mic on' : 'Mic off'}</span>
                  <span className={`px-2.5 py-1 rounded-full ${isCameraOn ? 'bg-blue-500/15 text-blue-300' : 'bg-white/5'}`}>{isCameraOn ? 'Cam on' : 'Cam off'}</span>
                </div>
              </div>
            )}

            {participants.map((p) => {
              const statusCfg = STATUS_CONFIG[p.status] || STATUS_CONFIG.reading;
              return (
                <div key={p.socketId} className="rounded-[22px] bg-white/[0.03] border border-white/8 p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full overflow-hidden border border-white/10">
                      <img src={p.avatarUrl} alt={p.displayName || p.username} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{p.displayName || p.username}</p>
                      <p className="text-xs text-white/45 truncate">{p.headline || 'In session'}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-3 text-xs flex-wrap">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] ${statusCfg.cls}`}>{statusCfg.icon} {statusCfg.label}</span>
                    <span className={`px-2.5 py-1 rounded-full ${p.isMicOn ? 'bg-green-500/15 text-green-300' : 'bg-white/5 text-white/45'}`}>{p.isMicOn ? 'Mic' : 'Muted'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center: video or questions */}
        <section className={`overflow-y-auto p-4 md:p-6 space-y-4 ${activeTab === 'video' ? 'block' : 'hidden md:block'}`}>

          {/* Center tab toggle */}
          <div className="flex gap-2 rounded-2xl bg-white/5 p-1 w-fit flex-wrap">
            <button
              onClick={() => setCenterTab('video')}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${centerTab === 'video' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'}`}
            >
              <Video size={14} className="inline mr-2" />Video
            </button>
            <button
              onClick={() => setCenterTab('questions')}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 ${centerTab === 'questions' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'}`}
            >
              <HelpCircle size={14} />
              Questions
              {questions.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-blue-500/25 text-blue-300 text-[10px] font-bold">
                  {questions.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setCenterTab('room-ai')}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 ${centerTab === 'room-ai' ? 'bg-purple-500/20 text-purple-200' : 'text-white/40 hover:text-white/60'}`}
            >
              <Users size={14} />
              Room AI
              {roomAiMessages.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-purple-500/25 text-purple-300 text-[10px] font-bold">
                  {roomAiMessages.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setCenterTab('my-ai')}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 ${centerTab === 'my-ai' ? 'bg-teal-500/20 text-teal-200' : 'text-white/40 hover:text-white/60'}`}
            >
              <Lock size={14} />
              My AI
              {privateAiMessages.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-teal-500/25 text-teal-300 text-[10px] font-bold">
                  {privateAiMessages.length}
                </span>
              )}
            </button>
          </div>

          <div className={centerTab === 'video' ? '' : 'hidden'}>
            <>
              {/* Local video */}
              {!isLurking && (
                <div className="rounded-[28px] glass overflow-hidden relative min-h-[280px]">
                  <video
                    ref={(el) => {
                      localVideoRef.current = el;
                      if (el) el.srcObject = localStreamRef.current;
                    }}
                    autoPlay
                    playsInline
                    muted
                    style={{ transform: 'scaleX(-1)' }}
                    className={`w-full h-full min-h-[280px] object-cover bg-black/35 ${localStreamRef.current && isCameraOn ? 'block' : 'hidden'}`}
                  />
                  {(!localStreamRef.current || !isCameraOn) && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[radial-gradient(circle_at_top,_rgba(96,165,250,0.16),_transparent_35%)]">
                      <div className="w-24 h-24 rounded-full overflow-hidden border border-white/10">
                        <img src={currentUser.avatarUrl} alt={currentUser.displayName} className="w-full h-full object-cover" />
                      </div>
                      <div className="text-center">
                        <p className="text-xl font-semibold">{currentUser.displayName || currentUser.username}</p>
                        <p className="text-sm text-white/45">Camera is off</p>
                      </div>
                    </div>
                  )}
                  <div className="absolute bottom-4 left-4 right-4 rounded-[20px] bg-black/40 border border-white/10 px-4 py-3 backdrop-blur-md flex items-center justify-between gap-4">
                    <div>
                      <p className="font-semibold">{currentUser.displayName || currentUser.username}</p>
                      <p className="text-xs text-white/45">{roomStatusMessage}</p>
                    </div>
                    <div className="flex gap-2 text-xs">
                      <span className={`px-2.5 py-1 rounded-full ${isMicOn ? 'bg-green-500/20 text-green-200' : 'bg-white/10 text-white/50'}`}>{isMicOn ? 'Mic' : 'Muted'}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Participant tiles */}
              <div className="grid xl:grid-cols-2 gap-4">
                {participants.length > 0 ? participants.map((p) => (
                  <VideoTile
                    key={p.socketId}
                    label={p.displayName || p.username}
                    subtitle={p.headline || 'Connected live'}
                    stream={p.stream}
                    isCameraOn={p.isCameraOn}
                    avatarUrl={p.avatarUrl}
                    status={p.status}
                  />
                )) : (
                  <div className="xl:col-span-2 glass my-8 rounded-[28px] p-8 text-center">
                    <p className="text-lg font-semibold mb-2">Waiting for others to join</p>
                    <p className="text-sm text-white/45">Video tiles will appear here when participants join.</p>
                  </div>
                )}
              </div>

              {/* Room insight */}
              <div className="glass rounded-[28px] p-6">
                <div className="flex items-center gap-3 mb-4">
                  <Sparkles size={18} className="text-blue-400" />
                  <h4 className="font-semibold">Room insight</h4>
                </div>
                <div className="grid md:grid-cols-2 gap-3 text-sm text-white/55">
                  <div className="rounded-[20px] bg-white/[0.03] border border-white/8 p-4">
                    <p className="text-white/85 font-medium mb-1">Live session</p>
                    <p>{(isLurking ? 0 : 1) + participants.length} connected · Phase: {roomPhase}</p>
                    {pomodoroState && (
                      <p className="mt-1 text-blue-300">
                        🍅 {pomodoroState.cycleType} · {formatPomodoroTime(pomodoroState)} left
                      </p>
                    )}
                  </div>
                  <div className="rounded-[20px] bg-white/[0.03] border border-white/8 p-4">
                    <p className="text-white/85 font-medium mb-1">Group status</p>
                    <p>
                      {participants.filter((p) => p.status === 'stuck').length > 0
                        ? `${participants.filter((p) => p.status === 'stuck').length} stuck 🆘`
                        : participants.filter((p) => p.status === 'coding').length > 0
                          ? `${participants.filter((p) => p.status === 'coding').length} coding ⌨`
                          : 'Group is reading 📖'}
                    </p>
                  </div>
                </div>
              </div>
            </>
          </div>

          {/* Room AI panel */}
          <div className={centerTab === 'room-ai' ? '' : 'hidden'}>
            <div className="glass rounded-[28px] flex flex-col" style={{ height: '70vh' }}>
              {/* Header */}
              <div className="p-5 border-b border-white/10 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full border border-purple-500/30 bg-purple-500/10 flex items-center justify-center">
                    <Users size={18} className="text-purple-400" />
                  </div>
                  <div>
                    <p className="font-semibold text-purple-200">Room AI</p>
                    <p className="text-xs text-white/40">Everyone can see this conversation</p>
                  </div>
                  <div className="ml-auto flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                    <span className="text-xs text-white/40">Live</span>
                  </div>
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {roomAiMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center gap-4 py-8">
                    <div className="w-16 h-16 rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
                      <BrainCircuit size={28} className="text-purple-400" />
                    </div>
                    <div>
                      <p className="font-semibold text-white/70 mb-1">Room AI is ready</p>
                      <p className="text-xs text-white/35">
                        {isHost ? 'Ask a question below — everyone in the room will see the AI response.' : 'The host can ask NexusAI questions here. Responses are visible to everyone.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  roomAiMessages.map((m) => {
                    const isAiMsg = !m.isQuestion;
                    return (
                      <div key={m.id} className={`flex gap-3 ${m.isQuestion ? 'flex-row-reverse' : ''}`}>
                        <div className={`w-8 h-8 rounded-full overflow-hidden shrink-0 border ${isAiMsg ? 'border-purple-500/30 bg-purple-500/10' : 'border-white/10'} flex items-center justify-center`}>
                          {isAiMsg
                            ? <BrainCircuit size={14} className="text-purple-400" />
                            : <img src={m.senderAvatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.senderName}`} alt={m.senderName} className="w-full h-full object-cover" />}
                        </div>
                        <div className={`max-w-[80%] ${m.isQuestion ? 'text-right' : ''}`}>
                          <p className="text-[11px] text-white/35 mb-1">
                            {isAiMsg ? 'NexusAI' : m.senderName} · {formatTime(m.createdAt)}
                          </p>
                          <div className={`rounded-[18px] px-4 py-3 text-sm leading-relaxed ${
                            isAiMsg
                              ? 'bg-purple-500/15 border border-purple-500/25 text-purple-50 rounded-tl-sm'
                              : 'bg-blue-500/20 text-blue-50 rounded-tr-sm'
                          }`}>
                            {m.body}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={roomAiEndRef} />
              </div>

              {/* Input — host only */}
              {isHost ? (
                <form onSubmit={handleRoomAiSend} className="p-4 border-t border-white/10 shrink-0">
                  <div className="relative">
                    <input
                      value={roomAiInput}
                      onChange={(e) => setRoomAiInput(e.target.value)}
                      placeholder="Ask NexusAI — everyone will see the response..."
                      className="w-full rounded-2xl bg-purple-500/5 border border-purple-500/20 py-3 pl-4 pr-12 focus:outline-none focus:border-purple-500/50 transition-all text-sm placeholder-white/25"
                    />
                    <button
                      type="submit"
                      disabled={!roomAiInput.trim()}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-xl text-purple-400 hover:bg-purple-500/10 transition-colors disabled:opacity-30"
                    >
                      <Send size={18} />
                    </button>
                  </div>
                  <p className="text-[11px] text-white/25 mt-1.5 px-1">As host, your questions and AI responses are visible to all participants.</p>
                </form>
              ) : (
                <div className="p-4 border-t border-white/10 shrink-0">
                  <div className="rounded-2xl bg-white/5 border border-white/10 px-4 py-3 text-xs text-white/40 text-center flex items-center justify-center gap-2">
                    <Lock size={12} />
                    Only the room host can ask questions here
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* My AI panel */}
          <div className={centerTab === 'my-ai' ? '' : 'hidden'}>
            <div className="glass rounded-[28px] flex flex-col" style={{ height: '70vh' }}>
              {/* Header */}
              <div className="p-5 border-b border-white/10 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full border border-teal-500/30 bg-teal-500/10 flex items-center justify-center">
                    <Lock size={18} className="text-teal-400" />
                  </div>
                  <div>
                    <p className="font-semibold text-teal-200">My AI Tutor</p>
                    <p className="text-xs text-white/40">Private · Only you can see this</p>
                  </div>
                  <div className="ml-auto flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
                    <span className="text-xs text-white/40">Private</span>
                  </div>
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {privateAiMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center gap-4 py-8">
                    <div className="w-16 h-16 rounded-full bg-teal-500/10 border border-teal-500/20 flex items-center justify-center">
                      <BrainCircuit size={28} className="text-teal-400" />
                    </div>
                    <div>
                      <p className="font-semibold text-white/70 mb-1">Your private tutor is ready</p>
                      <p className="text-xs text-white/35">This conversation is only visible to you. Ask anything!</p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 w-full max-w-xs mt-2">
                      {['Explain this concept to me', 'Help me debug my code', 'What should I study next?'].map((suggestion) => (
                        <button
                          key={suggestion}
                          onClick={() => setPrivateAiInput(suggestion)}
                          className="text-xs px-3 py-2 rounded-xl bg-teal-500/10 border border-teal-500/20 text-teal-300 hover:bg-teal-500/20 transition-colors text-left"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  privateAiMessages.map((m) => {
                    const isAiMsg = !m.isQuestion;
                    return (
                      <div key={m.id} className={`flex gap-3 ${m.isQuestion ? 'flex-row-reverse' : ''}`}>
                        <div className={`w-8 h-8 rounded-full overflow-hidden shrink-0 border ${isAiMsg ? 'border-teal-500/30 bg-teal-500/10' : 'border-white/10'} flex items-center justify-center`}>
                          {isAiMsg
                            ? <BrainCircuit size={14} className="text-teal-400" />
                            : <img src={m.senderAvatarUrl || currentUser.avatarUrl} alt={m.senderName} className="w-full h-full object-cover" />}
                        </div>
                        <div className={`max-w-[80%] ${m.isQuestion ? 'text-right' : ''}`}>
                          <p className="text-[11px] text-white/35 mb-1">
                            {isAiMsg ? 'NexusAI' : 'You'} · {formatTime(m.createdAt)}
                          </p>
                          <div className={`rounded-[18px] px-4 py-3 text-sm leading-relaxed ${
                            isAiMsg
                              ? 'bg-teal-500/15 border border-teal-500/25 text-teal-50 rounded-tl-sm'
                              : 'bg-blue-500/20 text-blue-50 rounded-tr-sm'
                          }`}>
                            {m.body}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={privateAiEndRef} />
              </div>

              {/* Input — always available */}
              <form onSubmit={handlePrivateAiSend} className="p-4 border-t border-white/10 shrink-0">
                <div className="relative">
                  <input
                    value={privateAiInput}
                    onChange={(e) => setPrivateAiInput(e.target.value)}
                    placeholder="Ask your private AI tutor anything..."
                    className="w-full rounded-2xl bg-teal-500/5 border border-teal-500/20 py-3 pl-4 pr-12 focus:outline-none focus:border-teal-500/50 transition-all text-sm placeholder-white/25"
                  />
                  <button
                    type="submit"
                    disabled={!privateAiInput.trim()}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-xl text-teal-400 hover:bg-teal-500/10 transition-colors disabled:opacity-30"
                  >
                    <Send size={18} />
                  </button>
                </div>
                <p className="text-[11px] text-white/25 mt-1.5 px-1">Your conversation is completely private — no one else can see it.</p>
              </form>
            </div>
          </div>

          <div className={centerTab === 'questions' ? '' : 'hidden'}>
            {/* Questions panel */}
            <div className="glass rounded-[28px] p-6">
              <div className="flex items-center gap-3 mb-5">
                <HelpCircle size={18} className="text-blue-400" />
                <h4 className="font-semibold">Questions</h4>
                <span className="text-xs text-white/40">{questions.length} asked</span>
              </div>

              <div className="space-y-3 mb-5 max-h-96 overflow-y-auto">
                {questions.length === 0 && (
                  <p className="text-white/35 text-sm py-4 text-center">No questions yet. Be the first to ask one!</p>
                )}
                {[...questions].sort((a, b) => b.voteCount - a.voteCount).map((q) => (
                  <div key={q.id} className="rounded-[20px] bg-white/[0.03] border border-white/8 p-4 flex items-start gap-4">
                    <button
                      onClick={() => handleUpvoteQuestion(q.id)}
                      className="shrink-0 flex flex-col items-center gap-0.5 text-xs text-white/40 hover:text-blue-300 transition-colors pt-0.5"
                    >
                      <span className="text-base">▲</span>
                      <span className="font-semibold">{q.voteCount || 0}</span>
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm leading-relaxed">{q.body}</p>
                      <p className="text-[11px] text-white/35 mt-1.5">{q.isAnonymous ? 'Anonymous' : q.senderName} · {formatTime(q.createdAt)}</p>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSubmitQuestion} className="space-y-3">
                <textarea
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  rows={2}
                  placeholder="Ask a question about the current problem..."
                  className="w-full rounded-2xl bg-white/5 border border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-blue-500/50 resize-none"
                />
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs text-white/45 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isAnonymousQ}
                      onChange={(e) => setIsAnonymousQ(e.target.checked)}
                      className="rounded"
                    />
                    Post anonymously
                  </label>
                  <button
                    type="submit"
                    disabled={!questionInput.trim()}
                    className="px-4 py-2 rounded-xl bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 text-sm font-medium transition-colors disabled:opacity-40"
                  >
                    Ask
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>

        {/* Right sidebar: chat */}
        <aside className={`glass border-l border-white/10 flex flex-col ${activeTab === 'chat' ? 'flex' : 'hidden md:flex'}`}>
          <div className="p-5 border-b border-white/10">
            <p className="font-semibold flex items-center gap-2">
              <MessageSquare size={17} className="text-blue-400" />
              Live Chat
            </p>
            <p className="text-xs text-white/45 mt-1">
              {chatLocked ? '🔒 Locked during PROBLEM phase' : 'Messages are live and persisted.'}
            </p>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.filter((m) => m.messageType !== 'ai').map((message) => {
              const isOwn = message.senderUserId === currentUser.id;

              return (
                <div key={message.id}>
                  <div className={`flex gap-3 ${isOwn ? 'flex-row-reverse' : ''}`}>
                    <div className="w-8 h-8 rounded-full overflow-hidden border border-white/10 shrink-0">
                      <img src={message.senderAvatarUrl} alt={message.senderName} className="w-full h-full object-cover" />
                    </div>
                    <div className={`max-w-[80%] ${isOwn ? 'text-right' : ''}`}>
                      <p className="text-[11px] text-white/40 mb-1">{message.senderName} · {formatTime(message.createdAt)}</p>
                      <div className={`rounded-[18px] px-4 py-3 text-sm ${
                        isOwn
                          ? 'bg-blue-500/20 text-blue-50 rounded-tr-sm'
                          : 'bg-white/5 text-white/80 rounded-tl-sm'
                      }`}>
                        {message.body}
                      </div>
                    </div>
                  </div>

                  {/* Reaction bar */}
                  <div className={`flex gap-1 mt-1.5 ${isOwn ? 'justify-end mr-11' : 'ml-11'}`}>
                    {['👍', '🤯', '❓'].map((emoji) => {
                      const msgReactions = reactions[message.id] || [];
                      const myReact = msgReactions.find((r) => r.reaction === emoji && r.userId === currentUser.id);
                      const count = msgReactions.filter((r) => r.reaction === emoji).length;
                      return (
                        <button
                          key={emoji}
                          onClick={() => handleReaction(message.id, emoji)}
                          className={`px-2 py-0.5 rounded-full text-[11px] transition-colors ${
                            myReact ? 'bg-blue-500/20 text-blue-200' : 'bg-white/5 text-white/35 hover:bg-white/10'
                          }`}
                        >
                          {emoji}{count > 0 ? ` ${count}` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* "I don't understand" quick action */}
          {messages.length > 0 && !chatLocked && (
            <div className="px-4 pt-2 border-t border-white/5">
              <button
                onClick={() => {
                  const last = messages[messages.length - 1];
                  if (last && !last.messageType !== 'ai') handleReaction(last.id, '❓');
                }}
                className="w-full py-2 rounded-xl bg-white/5 text-white/40 text-xs hover:bg-white/8 hover:text-white/60 transition-colors"
              >
                ❓ I don't understand the last message
              </button>
            </div>
          )}

          <form onSubmit={handleSendMessage} className="p-4 border-t border-white/10 space-y-2">
            {chatLocked ? (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-500/20 px-4 py-3 text-xs text-amber-300 text-center">
                🔒 Chat unlocked in DISCUSSION phase
              </div>
            ) : (
              <>
                {/* Insight class selector */}
                <div className="flex gap-1">
                  {CHAT_CONTEXTS.map((ctx) => (
                    <button
                      key={ctx.emoji}
                      type="button"
                      onClick={() => setChatContext(ctx.emoji)}
                      title={ctx.label}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                        chatContext === ctx.emoji
                          ? 'bg-blue-500/25 text-blue-200'
                          : 'bg-white/5 text-white/35 hover:text-white/60'
                      }`}
                    >
                      {ctx.emoji} <span className="hidden sm:inline">{ctx.label}</span>
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={chatContext === '💬' ? 'Send a message...' : `${chatContext} Type here...`}
                    className="w-full rounded-2xl bg-white/5 border border-white/10 py-3 pl-4 pr-12 focus:outline-none focus:border-blue-500/50 transition-all text-sm"
                  />
                  <button
                    type="submit"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-xl text-blue-400 hover:bg-white/5 transition-colors"
                  >
                    <Send size={18} />
                  </button>
                </div>
              </>
            )}
          </form>
        </aside>
      </div>

      {/* Mobile nav */}
      <div className="md:hidden fixed bottom-0 left-0 w-full h-16 glass border-t border-white/10 z-40 flex justify-around items-center px-4">
        <button
          onClick={() => setActiveTab('people')}
          className={`flex flex-col items-center gap-1 text-[9px] font-bold uppercase tracking-widest ${activeTab === 'people' ? 'text-blue-400' : 'text-white/40'}`}
        >
          <Users size={18} />People
        </button>
        <button
          onClick={() => setActiveTab('video')}
          className={`flex flex-col items-center gap-1 text-[9px] font-bold uppercase tracking-widest ${activeTab === 'video' ? 'text-blue-400' : 'text-white/40'}`}
        >
          <Video size={18} />Video
        </button>
        <button
          onClick={() => setActiveTab('chat')}
          className={`flex flex-col items-center gap-1 text-[9px] font-bold uppercase tracking-widest ${activeTab === 'chat' ? 'text-blue-400' : 'text-white/40'}`}
        >
          <MessageSquare size={18} />Chat
        </button>
        <button
          onClick={() => { setActiveTab('video'); setCenterTab('room-ai'); }}
          className={`flex flex-col items-center gap-1 text-[9px] font-bold uppercase tracking-widest ${centerTab === 'room-ai' || centerTab === 'my-ai' ? 'text-purple-400' : 'text-white/40'}`}
        >
          <BrainCircuit size={18} />AI
        </button>
      </div>
    </div>
  );
};

export default StudyRoom;
