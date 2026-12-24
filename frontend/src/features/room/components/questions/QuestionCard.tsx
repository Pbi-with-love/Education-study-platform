import React from 'react';
import { HelpCircle, MessageSquare, ThumbsUp } from 'lucide-react';
import type { Question } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { formatTime } from '../../format';
import type { OutboxMessage, RoomMessage } from '../../state/roomReducer';
import { AnswerList } from './AnswerList';

interface QuestionCardProps {
  question: Question;
  isOwn: boolean;
  hasVoted: boolean;
  canVoteQuestion: boolean;
  canAcceptAnswer: boolean;
  isLurking: boolean;
  isLive: boolean;
  chatLocked: boolean;
  isExpanded: boolean;
  isVoting: boolean;
  answers: RoomMessage[];
  loadedCount: number;
  pendingAnswers: OutboxMessage[];
  onToggleExpand: (questionId: string) => void;
  onVote: (questionId: string, vote: boolean) => void;
  onAcceptAnswer: (questionId: string, messageId: string) => void;
  onSendAnswer: (questionId: string, body: string) => boolean;
  onRetryMessage: (localId: string) => void;
  onDeleteMessage: (localId: string) => void;
  voteButtonRef?: (el: HTMLButtonElement | null) => void;
  onVoteFocus?: () => void;
  onVoteBlur?: (event: React.FocusEvent<HTMLButtonElement>) => void;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  isOwn,
  hasVoted,
  canVoteQuestion,
  canAcceptAnswer,
  isLurking,
  isLive,
  chatLocked,
  isExpanded,
  isVoting,
  answers,
  loadedCount,
  pendingAnswers,
  onToggleExpand,
  onVote,
  onAcceptAnswer,
  onSendAnswer,
  onRetryMessage,
  onDeleteMessage,
  voteButtonRef,
  onVoteFocus,
  onVoteBlur,
}) => {
  const answerLabel = `${question.answerCount} ${question.answerCount === 1 ? 'answer' : 'answers'}`;

  return (
    <article data-question-id={question.id} className="py-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {question.isAnonymous ? (
            <>
              <HelpCircle size={16} className="text-fg-muted shrink-0" aria-hidden="true" />
              <span className="font-bold text-fg-muted">Anonymous</span>
            </>
          ) : (
            <span className="font-bold text-fg-muted truncate">
              {question.author ? question.author.displayName : 'Deleted user'}
            </span>
          )}
          <span aria-hidden="true" className="text-fg-subtle">
            ·
          </span>
          <span className="text-fg-subtle tabular-nums shrink-0">
            {formatTime(question.createdAt)}
          </span>
        </div>
        {isOwn && <span className="text-xs text-primary font-bold">Asked by you</span>}
      </div>

      <p className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
        {question.body}
      </p>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        {canVoteQuestion ? (
          <Button
            ref={voteButtonRef}
            type="button"
            variant={hasVoted ? 'soft' : 'secondary'}
            aria-pressed={hasVoted}
            aria-label={`${hasVoted ? 'Remove vote for' : 'Vote for'} ${question.body}, ${question.voteCount} ${question.voteCount === 1 ? 'vote' : 'votes'}`}
            disabled={isVoting}
            onFocus={onVoteFocus}
            onBlur={onVoteBlur}
            onClick={() => onVote(question.id, !hasVoted)}
          >
            <ThumbsUp size={16} aria-hidden="true" />
            <span className="tabular-nums">{question.voteCount}</span>
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 min-h-11 text-xs text-fg-muted tabular-nums">
            <ThumbsUp size={16} aria-hidden="true" />
            <span>{question.voteCount}</span>
          </span>
        )}

        <Button
          type="button"
          variant="ghost"
          aria-expanded={isExpanded}
          onClick={() => onToggleExpand(question.id)}
        >
          <MessageSquare size={16} aria-hidden="true" />
          <span className="tabular-nums">{answerLabel}</span>
        </Button>
      </div>

      {isExpanded && (
        <AnswerList
          question={question}
          answers={answers}
          loadedCount={loadedCount}
          pendingAnswers={pendingAnswers}
          isOwnAnonymous={question.isAnonymous && isOwn}
          canAcceptAnswer={canAcceptAnswer}
          isLurking={isLurking}
          isLive={isLive}
          chatLocked={chatLocked}
          onAcceptAnswer={onAcceptAnswer}
          onSendAnswer={onSendAnswer}
          onRetryMessage={onRetryMessage}
          onDeleteMessage={onDeleteMessage}
        />
      )}
    </article>
  );
};
