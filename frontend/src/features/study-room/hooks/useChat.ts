import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ChatMessage, ReactionType } from '../../../types/api';
import type { TypedSocket } from '../../../types/socket';
import type { ReactionsMap } from '../types';

export interface UseChatOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  sessionId: string | null;
  currentUserId: string | null;
}

export function useChat({ socket, roomId, sessionId, currentUserId }: UseChatOptions) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatContext, setChatContext] = useState('💬');
  const [reactions, setReactions] = useState<ReactionsMap>({});
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!socket) return;

    const handleChatNew = (message: ChatMessage) => {
      setMessages((current) => [...current, message]);
    };

    const handleReactionNew = ({
      messageId,
      reaction,
      userId,
      username,
    }: {
      roomId: string;
      messageId: string;
      reaction: ReactionType;
      userId: string;
      username: string;
    }) => {
      setReactions((r) => ({
        ...r,
        [messageId]: [...(r[messageId] || []), { reaction, userId, username }],
      }));
    };

    const handleReactionRemoved = ({
      messageId,
      reaction,
      userId,
    }: {
      roomId: string;
      messageId: string;
      reaction: ReactionType;
      userId: string;
    }) => {
      setReactions((r) => ({
        ...r,
        [messageId]: (r[messageId] || []).filter(
          (rx) => !(rx.reaction === reaction && rx.userId === userId),
        ),
      }));
    };

    socket.on('chat:new', handleChatNew);
    socket.on('reaction:new', handleReactionNew);
    socket.on('reaction:removed', handleReactionRemoved);

    return () => {
      socket.off('chat:new', handleChatNew);
      socket.off('reaction:new', handleReactionNew);
      socket.off('reaction:removed', handleReactionRemoved);
    };
  }, [socket]);

  const handleSendMessage = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault();
      const body = chatInput.trim();
      if (!body || !socket || !roomId || !sessionId) return;
      const prefixed = chatContext === '💬' ? body : `${chatContext} ${body}`;
      socket.emit('chat:send', { roomId, sessionId, body: prefixed });
      setChatInput('');
    },
    [chatContext, chatInput, roomId, sessionId, socket],
  );

  const handleReaction = useCallback(
    (messageId: string, reaction: ReactionType) => {
      if (!socket || !roomId || !currentUserId) return;
      const myReaction = (reactions[messageId] || []).find(
        (r) => r.reaction === reaction && r.userId === currentUserId,
      );
      socket.emit(myReaction ? 'reaction:remove' : 'reaction:send', {
        roomId,
        messageId,
        reaction,
      });
    },
    [currentUserId, reactions, roomId, socket],
  );

  const resetChat = useCallback(() => {
    setMessages([]);
    setReactions({});
    setChatInput('');
  }, []);

  return {
    messages,
    setMessages,
    chatInput,
    setChatInput,
    chatContext,
    setChatContext,
    reactions,
    setReactions,
    messagesEndRef,
    handleSendMessage,
    handleReaction,
    resetChat,
  };
}
