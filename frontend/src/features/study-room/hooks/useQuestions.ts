import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { RoomQuestion } from '../../../types/api';
import type { TypedSocket } from '../../../types/socket';

export interface UseQuestionsOptions {
  socket: TypedSocket | null;
  roomId: string | null;
}

export function useQuestions({ socket, roomId }: UseQuestionsOptions) {
  const [questions, setQuestions] = useState<RoomQuestion[]>([]);
  const [questionInput, setQuestionInput] = useState('');
  const [isAnonymousQ, setIsAnonymousQ] = useState(false);

  useEffect(() => {
    if (!socket) return;

    const handleQuestionNew = (q: RoomQuestion) => {
      setQuestions((prev) => [...prev, q]);
    };

    const handleQuestionUpvoted = ({
      questionId,
      voteCount,
    }: {
      roomId: string;
      questionId: string;
      voteCount: number;
    }) => {
      setQuestions((prev) =>
        prev.map((q) => (q.id === questionId ? { ...q, voteCount } : q)),
      );
    };

    socket.on('question:new', handleQuestionNew);
    socket.on('question:upvoted', handleQuestionUpvoted);

    return () => {
      socket.off('question:new', handleQuestionNew);
      socket.off('question:upvoted', handleQuestionUpvoted);
    };
  }, [socket]);

  const handleSubmitQuestion = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      const body = questionInput.trim();
      if (!body || !socket || !roomId) return;
      socket.emit('question:ask', { roomId, body, isAnonymous: isAnonymousQ });
      setQuestionInput('');
    },
    [isAnonymousQ, questionInput, roomId, socket],
  );

  const handleUpvoteQuestion = useCallback(
    (questionId: string) => {
      if (!socket || !roomId) return;
      socket.emit('question:upvote', { roomId, questionId });
    },
    [roomId, socket],
  );

  return {
    questions,
    setQuestions,
    questionInput,
    setQuestionInput,
    isAnonymousQ,
    setIsAnonymousQ,
    handleSubmitQuestion,
    handleUpvoteQuestion,
  };
}
