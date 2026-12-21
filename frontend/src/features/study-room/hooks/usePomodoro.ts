import { useCallback, useEffect, useRef, useState } from 'react';
import type { PomodoroCycleType, PomodoroState } from '../../../types/api';
import type { TypedSocket } from '../../../types/socket';
import { formatPomodoroTime } from '../format';

export interface UsePomodoroOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  sessionId: string | null;
  onStatusMessage?: (message: string) => void;
}

export function usePomodoro({
  socket,
  roomId,
  sessionId,
  onStatusMessage,
}: UsePomodoroOptions) {
  const [pomodoroState, setPomodoroState] = useState<PomodoroState | null>(null);
  const [, setPomodoroTick] = useState(0);
  const [showPomodoroMenu, setShowPomodoroMenu] = useState(false);

  const onStatusMessageRef = useRef(onStatusMessage);
  onStatusMessageRef.current = onStatusMessage;

  useEffect(() => {
    if (!pomodoroState || pomodoroState.status !== 'running') return;
    const interval = setInterval(() => setPomodoroTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [pomodoroState]);

  useEffect(() => {
    if (!socket) return;

    const handleSync = (data: PomodoroState) => {
      setPomodoroState(data);
    };

    const handleEnded = () => {
      setPomodoroState(null);
      onStatusMessageRef.current?.('Pomodoro session ended.');
    };

    socket.on('pomodoro:sync', handleSync);
    socket.on('pomodoro:ended', handleEnded);

    return () => {
      socket.off('pomodoro:sync', handleSync);
      socket.off('pomodoro:ended', handleEnded);
    };
  }, [socket]);

  const handleStartPomodoro = useCallback(
    (cycleType: PomodoroCycleType, durationMinutes: number) => {
      if (!socket || !roomId) return;
      socket.emit('pomodoro:start', {
        roomId,
        sessionId,
        cycleType,
        durationMinutes,
      });
      setShowPomodoroMenu(false);
    },
    [roomId, sessionId, socket],
  );

  const handlePomodoroToggle = useCallback(() => {
    if (!socket || !roomId || !pomodoroState) return;
    if (pomodoroState.status === 'running') {
      socket.emit('pomodoro:pause', { roomId });
    } else {
      socket.emit('pomodoro:resume', { roomId });
    }
  }, [pomodoroState, roomId, socket]);

  const handlePomodoroCancel = useCallback(() => {
    if (!socket || !roomId) return;
    socket.emit('pomodoro:cancel', { roomId });
  }, [roomId, socket]);

  return {
    pomodoroState,
    setPomodoroState,
    showPomodoroMenu,
    setShowPomodoroMenu,
    formattedTime: formatPomodoroTime(pomodoroState),
    handleStartPomodoro,
    handlePomodoroToggle,
    handlePomodoroCancel,
  };
}
