import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AiPrivateMessage, AiRoomMessage, AuthUser } from '../../../types/api';
import type { TypedSocket } from '../../../types/socket';
import type { CenterTab } from '../types';

export interface UseRoomAiOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  sessionId: string | null;
  currentUser: AuthUser | null;
  centerTab: CenterTab;
}

export function useRoomAi({
  socket,
  roomId,
  sessionId,
  currentUser,
  centerTab,
}: UseRoomAiOptions) {
  const [roomAiMessages, setRoomAiMessages] = useState<AiRoomMessage[]>([]);
  const [privateAiMessages, setPrivateAiMessages] = useState<AiPrivateMessage[]>([]);
  const [roomAiInput, setRoomAiInput] = useState('');
  const [privateAiInput, setPrivateAiInput] = useState('');
  const roomAiEndRef = useRef<HTMLDivElement | null>(null);
  const privateAiEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (centerTab === 'room-ai') roomAiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (centerTab === 'my-ai') privateAiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomAiMessages, privateAiMessages, centerTab]);

  useEffect(() => {
    if (!socket) return;

    const handleRoomAiNew = (msg: AiRoomMessage) => {
      setRoomAiMessages((prev) => [...prev, msg]);
    };

    const handlePrivateAiNew = (msg: AiPrivateMessage) => {
      setPrivateAiMessages((prev) => [...prev, msg]);
    };

    socket.on('ai:room:new', handleRoomAiNew);
    socket.on('ai:private:new', handlePrivateAiNew);

    return () => {
      socket.off('ai:room:new', handleRoomAiNew);
      socket.off('ai:private:new', handlePrivateAiNew);
    };
  }, [socket]);

  const handleRoomAiSend = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault();
      const body = roomAiInput.trim();
      if (!body || !socket || !roomId || !sessionId) return;
      socket.emit('ai:room:ask', { roomId, sessionId, body });
      setRoomAiInput('');
    },
    [roomAiInput, roomId, sessionId, socket],
  );

  const handlePrivateAiSend = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault();
      const body = privateAiInput.trim();
      if (!body || !socket || !currentUser) return;
      setPrivateAiMessages((prev) => [
        ...prev,
        {
          id: `local-${Date.now()}`,
          body,
          createdAt: new Date().toISOString(),
          isQuestion: true,
          senderName: currentUser.displayName || currentUser.username,
          senderAvatarUrl: currentUser.avatarUrl,
        },
      ]);
      socket.emit('ai:private:ask', { body });
      setPrivateAiInput('');
    },
    [currentUser, privateAiInput, socket],
  );

  const resetAiMessages = useCallback(() => {
    setRoomAiMessages([]);
    setPrivateAiMessages([]);
  }, []);

  return {
    roomAiMessages,
    setRoomAiMessages,
    privateAiMessages,
    setPrivateAiMessages,
    roomAiInput,
    setRoomAiInput,
    privateAiInput,
    setPrivateAiInput,
    roomAiEndRef,
    privateAiEndRef,
    handleRoomAiSend,
    handlePrivateAiSend,
    resetAiMessages,
  };
}
