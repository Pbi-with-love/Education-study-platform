import React, { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Send } from 'lucide-react';
import type { Question } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { formatTime } from '../../format';
import type { OutboxMessage, RoomMessage } from '../../state/roomReducer';

interface AnswerListProps {
  question: Question;
  answers: RoomMessage[];
  loadedCount: number;
  pendingAnswers: OutboxMessage[];
  isOwnAnonymous: boolean;
  canAcceptAnswer: boolean;
  isLurking: boolean;
  isLive: boolean;
  chatLocked: boolean;
  onAcceptAnswer: (questionId: string, messageId: string) => void;
  onSendAnswer: (questionId: string, body: string) => boolean;
  onRetryMessage: (localId: string) => void;
  onDeleteMessage: (localId: string) => void;
  onRestoreFocus?: () => void;
}

export const AnswerList: React.FC<AnswerListProps> = ({
  question,
  answers,
  loadedCount,
  pendingAnswers,
  isOwnAnonymous,
  canAcceptAnswer,
  isLurking,
  isLive,
  chatLocked,
  onAcceptAnswer,
  onSendAnswer,
  onRetryMessage,
  onDeleteMessage,
  onRestoreFocus,
}) => {
  const [draft, setDraft] = useState('');
  const pendingAcceptIdRef = useRef<string | null>(null);
  const acceptedId = question.acceptedAnswer?.messageId ?? null;

  useEffect(() => {
    if (pendingAcceptIdRef.current && acceptedId === pendingAcceptIdRef.current) {
      pendingAcceptIdRef.current = null;
      if (document.activeElement === document.body) {
        onRestoreFocus?.();
      }
    }
  }, [acceptedId, onRestoreFocus]);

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
        <div className="bg-success-tint rounded-xl p-3 space-y-1">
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
          <p className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {question.acceptedAnswer.body}
          </p>
        </div>
      )}

      {loadedCount < question.answerCount && (
        <p className="text-xs text-fg-muted">
          Showing {loadedCount} of {question.answerCount} answers. Older ones are no longer loaded.
        </p>
      )}

      {answers.length > 0 && (
        <div className="space-y-2">
          {answers.map((answer) => {
            const senderLabel = answer.senderName || 'Deleted user';
            return (
              <div key={answer.id} className="bg-surface-2 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2 min-w-0 text-xs text-fg-muted">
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
                <p className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {answer.body}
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
            return (
              <div
                key={item.localId}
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
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={!isLive}
                      onClick={() => onRetryMessage(item.localId)}
                    >
                      Retry
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => onDeleteMessage(item.localId)}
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
            🔒 Chat unlocked in DISCUSSION phase
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2">
            {isOwnAnonymous && (
              <p className="text-xs text-warning">This answer shows your name.</p>
            )}
            <Label htmlFor={`answer-input-${question.id}`} className="sr-only">
              Write an answer
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={`answer-input-${question.id}`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write an answer..."
                className="flex-1 min-w-0"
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
