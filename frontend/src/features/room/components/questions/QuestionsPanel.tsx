import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Question } from '@nexus/contracts';
import type { MentionCandidate } from '../../../chat';
import type { ContentAction, Role } from '../../state/moderation';
import { answersOf, canAccept, canVote, sortQuestions } from '../../state/questions';
import type { CommandResult } from '../../state/RoomProvider';
import type { OlderState, OutboxMessage, RoomMessage } from '../../state/roomReducer';
import { AskForm } from './AskForm';
import { QuestionCard } from './QuestionCard';

interface QuestionsPanelProps {
  selfName: string;
  currentUserId?: string;
  mentionCandidates?: readonly MentionCandidate[];
  isLurking: boolean;
  canControl: boolean;
  isLive: boolean;
  chatLocked: boolean;
  questions: Question[];
  askedIds: string[];
  votedIds: string[];
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  hasOlder?: boolean;
  olderStatus?: OlderState['status'];
  onLoadOlderMessages?: () => void;
  expandedIds: string[];
  focusQuestionRequest?: { id: string; seq: number } | null;
  askAnonymous: boolean;
  onAskAnonymousChange: (isAnonymous: boolean) => void;
  onToggleExpand: (questionId: string) => void;
  onAskQuestion: (body: string, isAnonymous: boolean) => Promise<CommandResult>;
  onVoteQuestion: (questionId: string, vote: boolean) => Promise<void>;
  onAcceptAnswer: (questionId: string, messageId: string) => Promise<void>;
  onSendAnswer: (questionId: string, body: string) => boolean;
  onRetryMessage: (clientMessageId: string) => void;
  onDeleteMessage: (clientMessageId: string) => void;
  myRole?: Role;
  listRef?: React.RefObject<HTMLDivElement | null>;
  onQuestionAction?: (
    action: ContentAction,
    question: Question,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onMessageAction?: (
    action: ContentAction,
    message: RoomMessage,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onPinAnswer?: (
    target: { id: string; body: string; senderName: string | null },
    triggerEl: HTMLButtonElement | null,
  ) => void;
}

export const QuestionsPanel: React.FC<QuestionsPanelProps> = ({
  selfName,
  currentUserId,
  mentionCandidates = [],
  isLurking,
  canControl,
  isLive,
  chatLocked,
  questions,
  askedIds,
  votedIds,
  messages,
  outbox,
  hasOlder = false,
  olderStatus = 'idle',
  onLoadOlderMessages,
  expandedIds,
  focusQuestionRequest,
  askAnonymous,
  onAskAnonymousChange,
  onToggleExpand,
  onAskQuestion,
  onVoteQuestion,
  onAcceptAnswer,
  onSendAnswer,
  onRetryMessage,
  onDeleteMessage,
  myRole = 'member',
  listRef,
  onQuestionAction,
  onMessageAction,
  onPinAnswer,
}) => {
  const [votingIds, setVotingIds] = useState<ReadonlySet<string>>(() => new Set());
  const votingIdsRef = useRef<Set<string>>(new Set());
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const answersButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const sortedQuestions = useMemo(() => sortQuestions(questions), [questions]);

  useEffect(() => {
    if (!focusQuestionRequest) return;
    const card = cardRefs.current[focusQuestionRequest.id];
    const btn = answersButtonRefs.current[focusQuestionRequest.id];
    if (card && typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ block: 'nearest' });
    }
    btn?.focus();
  }, [focusQuestionRequest]);

  async function handleVote(questionId: string, vote: boolean): Promise<void> {
    if (votingIdsRef.current.has(questionId)) return;
    votingIdsRef.current.add(questionId);
    setVotingIds(new Set(votingIdsRef.current));
    try {
      await onVoteQuestion(questionId, vote);
    } finally {
      votingIdsRef.current.delete(questionId);
      setVotingIds(new Set(votingIdsRef.current));
    }
  }

  return (
    <section
      aria-label="Questions"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-1"
    >
      <div ref={listRef} tabIndex={-1} className="flex-1 min-h-0 overflow-y-auto p-4 focus:outline-none">
        {!isLurking && (
          <AskForm
            selfName={selfName}
            isAnonymous={askAnonymous}
            onAnonymousChange={onAskAnonymousChange}
            onAsk={onAskQuestion}
          />
        )}

        {sortedQuestions.length === 0 ? (
          <p className="text-sm text-fg-muted py-4">No questions yet.</p>
        ) : (
          <div className="divide-y divide-line">
            {sortedQuestions.map((question) => {
              const isOwn = askedIds.includes(question.id);
              const hasVoted = votedIds.includes(question.id);
              const { answers, loadedCount } = answersOf(
                question.id,
                messages,
                question.acceptedAnswer,
              );
              const pendingAnswers = outbox.filter(
                (item) => item.questionId === question.id && !item.hidden,
              );

              return (
                <QuestionCard
                  key={question.id}
                  question={question}
                  isOwn={isOwn}
                  hasVoted={hasVoted}
                  canVoteQuestion={canVote(question.id, askedIds, isLurking)}
                  canAcceptAnswer={canAccept(question.id, askedIds, canControl, isLurking)}
                  isLurking={isLurking}
                  isLive={isLive}
                  chatLocked={chatLocked}
                  isExpanded={expandedIds.includes(question.id)}
                  isVoting={votingIds.has(question.id)}
                  answers={answers}
                  loadedCount={loadedCount}
                  pendingAnswers={pendingAnswers}
                  hasOlder={hasOlder}
                  olderStatus={olderStatus}
                  onLoadOlderMessages={onLoadOlderMessages}
                  onToggleExpand={onToggleExpand}
                  onVote={(id, vote) => void handleVote(id, vote)}
                  onAcceptAnswer={(qId, msgId) => void onAcceptAnswer(qId, msgId)}
                  onSendAnswer={onSendAnswer}
                  onRetryMessage={onRetryMessage}
                  onDeleteMessage={onDeleteMessage}
                  cardRef={(el) => {
                    cardRefs.current[question.id] = el;
                  }}
                  answersButtonRef={(el) => {
                    answersButtonRefs.current[question.id] = el;
                  }}
                  myRole={myRole}
                  currentUserId={currentUserId}
                  mentionCandidates={mentionCandidates}
                  onQuestionAction={onQuestionAction}
                  onMessageAction={onMessageAction}
                  onPinAnswer={onPinAnswer}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
