import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Question } from '@nexus/contracts';
import { answersOf, canAccept, canVote, sortQuestions } from '../../state/questions';
import type { CommandResult } from '../../state/RoomProvider';
import type { OutboxMessage, RoomMessage } from '../../state/roomReducer';
import { AskForm } from './AskForm';
import { QuestionCard } from './QuestionCard';

interface QuestionsPanelProps {
  selfName: string;
  isLurking: boolean;
  canControl: boolean;
  isLive: boolean;
  chatLocked: boolean;
  questions: Question[];
  askedIds: string[];
  votedIds: string[];
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  expandedIds: string[];
  askAnonymous: boolean;
  onAskAnonymousChange: (isAnonymous: boolean) => void;
  onToggleExpand: (questionId: string) => void;
  onAskQuestion: (body: string, isAnonymous: boolean) => Promise<CommandResult>;
  onVoteQuestion: (questionId: string, vote: boolean) => Promise<void>;
  onAcceptAnswer: (questionId: string, messageId: string) => Promise<void>;
  onSendAnswer: (questionId: string, body: string) => boolean;
  onRetryMessage: (localId: string) => void;
  onDeleteMessage: (localId: string) => void;
}

export const QuestionsPanel: React.FC<QuestionsPanelProps> = ({
  selfName,
  isLurking,
  canControl,
  isLive,
  chatLocked,
  questions,
  askedIds,
  votedIds,
  messages,
  outbox,
  expandedIds,
  askAnonymous,
  onAskAnonymousChange,
  onToggleExpand,
  onAskQuestion,
  onVoteQuestion,
  onAcceptAnswer,
  onSendAnswer,
  onRetryMessage,
  onDeleteMessage,
}) => {
  const [votingIds, setVotingIds] = useState<ReadonlySet<string>>(() => new Set());
  const votingIdsRef = useRef<Set<string>>(new Set());
  const voteButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const focusedVoteIdRef = useRef<string | null>(null);

  const sortedQuestions = useMemo(() => sortQuestions(questions), [questions]);

  useLayoutEffect(() => {
    const targetId = focusedVoteIdRef.current;
    if (!targetId || votingIds.has(targetId)) return;
    const btn = voteButtonRefs.current[targetId];
    if (btn && !btn.disabled && document.activeElement !== btn) {
      btn.focus();
    }
  }, [sortedQuestions, votingIds]);

  async function handleVote(questionId: string, vote: boolean): Promise<void> {
    if (votingIdsRef.current.has(questionId)) return;
    if (document.activeElement === voteButtonRefs.current[questionId]) {
      focusedVoteIdRef.current = questionId;
    }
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
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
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
              const pendingAnswers = outbox.filter((item) => item.questionId === question.id);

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
                  onToggleExpand={onToggleExpand}
                  onVote={(id, vote) => void handleVote(id, vote)}
                  onAcceptAnswer={(qId, msgId) => void onAcceptAnswer(qId, msgId)}
                  onSendAnswer={onSendAnswer}
                  onRetryMessage={onRetryMessage}
                  onDeleteMessage={onDeleteMessage}
                  voteButtonRef={(el) => {
                    voteButtonRefs.current[question.id] = el;
                  }}
                  onVoteFocus={() => {
                    focusedVoteIdRef.current = question.id;
                  }}
                  onVoteBlur={(event) => {
                    const nextTarget = event.relatedTarget;
                    if (
                      nextTarget instanceof HTMLElement &&
                      nextTarget.getAttribute('role') !== 'tabpanel' &&
                      !event.currentTarget.disabled
                    ) {
                      if (focusedVoteIdRef.current === question.id) {
                        focusedVoteIdRef.current = null;
                      }
                    }
                  }}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
