import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Send } from 'lucide-react';
import type { Question } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { ContentMenu } from '../moderation/ContentMenu';
import { ChatInput, MessageText, type MentionCandidate } from '../../../chat';
import type { ContentAction, Role } from '../../state/moderation';
import { formatTime } from '../../format';
import { ROOM_MESSAGES } from '../../state/messages';
import type { OlderState, OutboxMessage, RoomMessage } from '../../state/roomReducer';
import { LOCKED_CHAT_TEXT } from '../../constants';

interface AnswerListProps {
  question: Question;
  currentUserId?: string;
  mentionCandidates?: readonly MentionCandidate[];
  answers: RoomMessage[];
  loadedCount: number;
  pendingAnswers: OutboxMessage[];
  hasOlder?: boolean;
  olderStatus?: OlderState['status'];
  onLoadOlderMessages?: () => void;
  isOwnAnonymous: boolean;
  canAcceptAnswer: boolean;
  isLurking: boolean;
  isLive: boolean;
  chatLocked: boolean;
  onAcceptAnswer: (questionId: string, messageId: string) => void;
  onSendAnswer: (questionId: string, body: string) => boolean;
  answerDraft?: string;
  onAnswerDraftChange?: (value: string) => void;
  onRetryMessage: (clientMessageId: string) => void;
  onDeleteMessage: (clientMessageId: string) => void;
  onRestoreFocus?: () => void;
  myRole?: Role;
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

export const AnswerList: React.FC<AnswerListProps> = ({
  question,
  currentUserId,
  mentionCandidates = [],
  answers,
  loadedCount,
  pendingAnswers,
  hasOlder = false,
  olderStatus = 'idle',
  onLoadOlderMessages,
  isOwnAnonymous,
  canAcceptAnswer,
  isLurking,
  isLive,
  chatLocked,
  onAcceptAnswer,
  onSendAnswer,
  answerDraft,
  onAnswerDraftChange,
  onRetryMessage,
  onDeleteMessage,
  onRestoreFocus,
  myRole = 'member',
  onMessageAction,
  onPinAnswer,
}) => {
  const [localDraft, setLocalDraft] = useState('');
  const draft = answerDraft ?? localDraft;
  const setDraft = onAnswerDraftChange ?? setLocalDraft;
  const pendingAcceptIdRef = useRef<string | null>(null);
  const loadOlderRef = useRef<HTMLButtonElement | null>(null);
  const loadOlderHadFocusRef = useRef(false);
  const acceptedId = question.acceptedAnswer?.messageId ?? null;

  useEffect(() => {
    if (pendingAcceptIdRef.current && acceptedId === pendingAcceptIdRef.current) {
      pendingAcceptIdRef.current = null;
      if (document.activeElement === document.body) {
        onRestoreFocus?.();
      }
    }
  }, [acceptedId, onRestoreFocus]);

  useLayoutEffect(() => {
    if (!hasOlder && loadOlderHadFocusRef.current) {
      loadOlderHadFocusRef.current = false;
      onRestoreFocus?.();
    }
  }, [hasOlder, onRestoreFocus]);

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (onSendAnswer(question.id, trimmed)) {
      setDraft('');
    }
  }

  return (
    <div className="space-y-3 pl-3 border-l border-line">
      {question.acceptedAnswer && (
        <div
          data-answer-id={question.acceptedAnswer.messageId}
          className="bg-success-tint rounded-xl p-3 space-y-1"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="inline-flex items-center gap-1 text-xs font-bold text-success">
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>Accepted answer</span>
              </p>
              <div className="flex items-center gap-2 min-w-0 text-xs text-fg-muted">
                <span
                  className="font-bold text-fg truncate min-w-0"
                  title={question.acceptedAnswer.senderName || 'Deleted user'}
                >
                  {question.acceptedAnswer.senderName || 'Deleted user'}
                </span>
                <span aria-hidden="true" className="shrink-0">
                  ·
                </span>
                <span className="tabular-nums shrink-0 whitespace-nowrap">
                  {formatTime(question.acceptedAnswer.createdAt)}
                </span>
              </div>
            </div>
            {(onMessageAction || onPinAnswer) && (
              <ContentMenu
                label={`Actions for answer from ${question.acceptedAnswer.senderName || 'Deleted user'}`}
                isAuthor={question.acceptedAnswer.senderUserId === currentUserId}
                role={myRole}
                isWatching={isLurking}
                compactOnDesktop
                onAction={(action, triggerEl) => {
                  const acc = question.acceptedAnswer;
                  if (!acc || !onMessageAction) return;
                  onMessageAction(
                    action,
                    {
                      id: acc.messageId,
                      body: acc.body,
                      messageType: 'text',
                      createdAt: acc.createdAt,
                      senderUserId: acc.senderUserId,
                      senderName: acc.senderName,
                      senderAvatarUrl: acc.senderAvatarUrl,
                      questionId: question.id,
                      reactions: [],
                      mentions: [],
                    },
                    triggerEl,
                  );
                }}
                onPin={
                  onPinAnswer
                    ? (triggerEl) =>
                        onPinAnswer(
                          {
                            id: question.acceptedAnswer!.messageId,
                            body: question.acceptedAnswer!.body,
                            senderName: question.acceptedAnswer!.senderName,
                          },
                          triggerEl,
                        )
                    : undefined
                }
              />
            )}
          </div>
          <p className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {question.acceptedAnswer.body}
          </p>
        </div>
      )}

      {loadedCount < question.answerCount && (
        <div className="space-y-2">
          <p className="text-xs text-fg-muted">
            Showing {loadedCount} of {question.answerCount} answers.
          </p>
          {hasOlder && (
            <div className="space-y-2">
              {olderStatus === 'failed' && (
                <p className="bg-danger-tint text-danger rounded-xl px-3 py-2 text-xs text-center">
                  {ROOM_MESSAGES.OLDER_LOAD_FAILED}
                </p>
              )}
              <Button
                ref={loadOlderRef}
                type="button"
                variant="secondary"
                className="w-full"
                aria-busy={olderStatus === 'loading'}
                aria-disabled={olderStatus === 'loading'}
                onClick={() => {
                  if (olderStatus !== 'loading') {
                    loadOlderHadFocusRef.current =
                      document.activeElement === loadOlderRef.current;
                    onLoadOlderMessages?.();
                  }
                }}
              >
                {olderStatus === 'loading'
                  ? 'Loading...'
                  : olderStatus === 'failed'
                    ? 'Try again'
                    : 'Load older messages'}
              </Button>
            </div>
          )}
        </div>
      )}

      {answers.length > 0 && (
        <div className="space-y-2">
          {answers.map((answer) => {
            const senderLabel = answer.senderName || 'Deleted user';
            return (
              <div
                key={answer.id}
                data-answer-id={answer.id}
                className="bg-surface-2 rounded-xl p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 min-w-0 text-xs text-fg-muted">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-fg truncate min-w-0" title={senderLabel}>
                      {senderLabel}
                    </span>
                    <span aria-hidden="true" className="shrink-0">
                      ·
                    </span>
                    <span className="tabular-nums shrink-0 whitespace-nowrap">
                      {formatTime(answer.createdAt)}
                    </span>
                  </div>
                  {(onMessageAction || onPinAnswer) && (
                    <ContentMenu
                      label={`Actions for answer from ${senderLabel}`}
                      isAuthor={answer.senderUserId === currentUserId}
                      role={myRole}
                      isWatching={isLurking}
                      compactOnDesktop
                      onAction={(action, triggerEl) =>
                        onMessageAction?.(action, answer, triggerEl)
                      }
                      onPin={
                        onPinAnswer
                          ? (triggerEl) =>
                              onPinAnswer(
                                {
                                  id: answer.id,
                                  body: answer.body,
                                  senderName: answer.senderName,
                                },
                                triggerEl,
                              )
                          : undefined
                      }
                    />
                  )}
                </div>
                <p className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  <MessageText
                    body={answer.body}
                    mentions={answer.mentions}
                    currentUserId={currentUserId}
                  />
                </p>
                {canAcceptAnswer && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      pendingAcceptIdRef.current = answer.id;
                      onAcceptAnswer(question.id, answer.id);
                    }}
                  >
                    Accept answer
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pendingAnswers.length > 0 && (
        <div className="space-y-2">
          {pendingAnswers.map((item) => {
            const isFailed = item.state === 'failed';
            const canRetry = isFailed && item.code !== 'MESSAGE_NOT_FOUND';
            return (
              <div
                key={item.clientMessageId}
                className={
                  isFailed
                    ? 'bg-danger-tint rounded-xl p-3 space-y-2'
                    : 'bg-surface-2 rounded-xl p-3 space-y-1 opacity-80'
                }
              >
                <p className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {item.body}
                </p>
                <div aria-live="polite">
                  {isFailed ? (
                    <p className="text-xs text-danger flex items-center gap-1 flex-wrap">
                      <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                      <span>Not sent</span>
                      {item.reason ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.reason}</span>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                </div>
                {isFailed ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    {canRetry && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!isLive}
                        onClick={() => onRetryMessage(item.clientMessageId)}
                      >
                        Retry
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => onDeleteMessage(item.clientMessageId)}
                    >
                      Delete
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-fg-muted">Sending...</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!isLurking && (
        chatLocked ? (
          <div className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-fg-muted text-center">
            {LOCKED_CHAT_TEXT}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2">
            {isOwnAnonymous && (
              <p className="text-xs text-warning">This answer shows your name.</p>
            )}
            <div className="flex items-center gap-2">
              <ChatInput
                id={`answer-input-${question.id}`}
                label="Write an answer"
                value={draft}
                onChange={setDraft}
                mentionCandidates={mentionCandidates}
                placeholder="Write an answer..."
              />
              <Button
                type="submit"
                variant="secondary"
                size="icon"
                aria-label="Send answer"
                title="Send answer"
              >
                <Send size={18} aria-hidden="true" />
              </Button>
            </div>
          </form>
        )
      )}
    </div>
  );
};
