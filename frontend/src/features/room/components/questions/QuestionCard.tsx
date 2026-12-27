import React, { useRef, useState } from 'react';
import { HelpCircle, MessageSquare, ThumbsUp } from 'lucide-react';
import type { Question } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { formatTime } from '../../format';
import type { ContentAction, Role } from '../../state/moderation';
import type { OlderState, OutboxMessage, RoomMessage } from '../../state/roomReducer';
import type { MentionCandidate } from '../../../chat';
import { ContentMenu } from '../moderation/ContentMenu';
import { AnswerList } from './AnswerList';
import { QuestionBookmark } from './QuestionBookmark';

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
  hasOlder?: boolean;
  olderStatus?: OlderState['status'];
  onLoadOlderMessages?: () => void;
  onToggleExpand: (questionId: string) => void;
  onVote: (questionId: string, vote: boolean) => void;
  onAcceptAnswer: (questionId: string, messageId: string) => void;
  onSendAnswer: (questionId: string, body: string) => boolean;
  answerDraft?: string;
  onAnswerDraftChange?: (value: string) => void;
  onRetryMessage: (clientMessageId: string) => void;
  onDeleteMessage: (clientMessageId: string) => void;
  cardRef?: (el: HTMLElement | null) => void;
  answersButtonRef?: (el: HTMLButtonElement | null) => void;
  isBookmarked: boolean;
  onToggleBookmark: (questionId: string) => void;
  bookmarkButtonRef?: (el: HTMLButtonElement | null) => void;
  myRole?: Role;
  currentUserId?: string;
  mentionCandidates?: readonly MentionCandidate[];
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
  hasOlder = false,
  olderStatus = 'idle',
  onLoadOlderMessages,
  onToggleExpand,
  onVote,
  onAcceptAnswer,
  onSendAnswer,
  answerDraft,
  onAnswerDraftChange,
  onRetryMessage,
  onDeleteMessage,
  cardRef,
  answersButtonRef,
  isBookmarked,
  onToggleBookmark,
  bookmarkButtonRef,
  myRole = 'member',
  currentUserId,
  mentionCandidates = [],
  onQuestionAction,
  onMessageAction,
  onPinAnswer,
}) => {
  const localAnswersBtnRef = useRef<HTMLButtonElement | null>(null);
  const [hasExpanded, setHasExpanded] = useState(isExpanded);
  if (isExpanded && !hasExpanded) {
    setHasExpanded(true);
  }
  const answerLabel = `${question.answerCount} ${question.answerCount === 1 ? 'answer' : 'answers'}`;
  const bodyId = `question-body-${question.id}`;

  return (
    <article ref={cardRef} data-question-id={question.id} className="py-4 space-y-3">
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
        <div className="flex items-center gap-2 shrink-0">
          {isOwn && <span className="text-xs text-primary font-bold">Asked by you</span>}
          {onQuestionAction && (
            <ContentMenu
              label={
                question.isAnonymous
                  ? 'Actions for anonymous question'
                  : `Actions for question from ${question.author?.displayName ?? 'Deleted user'}`
              }
              isAuthor={isOwn}
              role={myRole}
              isWatching={isLurking}
              onAction={(action, triggerEl) => onQuestionAction(action, question, triggerEl)}
            />
          )}
        </div>
      </div>

      <p id={bodyId} className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
        {question.body}
      </p>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        {canVoteQuestion ? (
          <Button
            type="button"
            variant={hasVoted ? 'soft' : 'secondary'}
            aria-pressed={hasVoted}
            aria-label={`${hasVoted ? 'Remove vote for' : 'Vote for'} ${question.body}, ${question.voteCount} ${question.voteCount === 1 ? 'vote' : 'votes'}`}
            aria-busy={isVoting}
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

        <div className="flex items-center gap-1">
          <QuestionBookmark
            questionId={question.id}
            describedById={bodyId}
            isBookmarked={isBookmarked}
            onToggle={onToggleBookmark}
            buttonRef={bookmarkButtonRef}
          />
          <Button
            ref={(el) => {
              localAnswersBtnRef.current = el;
              answersButtonRef?.(el);
            }}
            type="button"
            variant="ghost"
            className="text-sm px-2"
            aria-expanded={isExpanded}
            onClick={() => onToggleExpand(question.id)}
          >
            <MessageSquare size={16} aria-hidden="true" />
            <span className="tabular-nums">{answerLabel}</span>
          </Button>
        </div>
      </div>

      {hasExpanded && (
        <div hidden={!isExpanded}>
          <AnswerList
            question={question}
            currentUserId={currentUserId}
            mentionCandidates={mentionCandidates}
            answers={answers}
            loadedCount={loadedCount}
            pendingAnswers={pendingAnswers}
            hasOlder={hasOlder}
            olderStatus={olderStatus}
            onLoadOlderMessages={onLoadOlderMessages}
            isOwnAnonymous={question.isAnonymous && isOwn}
            canAcceptAnswer={canAcceptAnswer}
            isLurking={isLurking}
            isLive={isLive}
            chatLocked={chatLocked}
            onAcceptAnswer={onAcceptAnswer}
            onSendAnswer={onSendAnswer}
            answerDraft={answerDraft}
            onAnswerDraftChange={onAnswerDraftChange}
            onRetryMessage={onRetryMessage}
            onDeleteMessage={onDeleteMessage}
            onRestoreFocus={() => localAnswersBtnRef.current?.focus()}
            myRole={myRole}
            onMessageAction={onMessageAction}
            onPinAnswer={onPinAnswer}
          />
        </div>
      )}
    </article>
  );
};
