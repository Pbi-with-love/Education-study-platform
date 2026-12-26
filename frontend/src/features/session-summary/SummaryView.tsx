import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertCircle,
  Calendar,
  Check,
  Circle,
  Clock,
  Copy,
  Info,
  LoaderCircle,
  MessageSquare,
  Target,
  Users,
} from 'lucide-react';
import type { SessionSummary } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Textarea } from '../../components/ui/textarea';
import { formatDateLabel } from '../../lib/date';
import { errorText } from '../../lib/errors';

export interface SummaryViewProps {
  summary: SessionSummary | null;
  isLoading: boolean;
  error: unknown;
  hostMessage?: string;
  onRetry: () => void;
}

function getErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const SummaryView: React.FC<SummaryViewProps> = ({
  summary,
  isLoading,
  error,
  hostMessage,
  onRetry,
}) => {
  const errorCode = getErrorCode(error);
  const sessionId = summary?.sessionId ?? null;
  const [isCopying, setIsCopying] = useState(false);
  const [copyStatusCount, setCopyStatusCount] = useState<number | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyAttemptRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(sessionId);
  activeSessionIdRef.current = sessionId;

  useEffect(() => {
    copyAttemptRef.current += 1;
    setIsCopying(false);
    setCopyStatusCount(null);
    setCopyError(null);
  }, [sessionId]);

  const goals = summary?.me.goals ?? [];
  const totalCount = goals.length;
  const completedCount = goals.filter((goal) => goal.done).length;
  const unfinishedGoals = goals.filter((goal) => !goal.done);
  const allComplete = totalCount > 0 && unfinishedGoals.length === 0;
  const unfinishedText = unfinishedGoals.map((goal) => goal.text).join('\n');

  const handleCopyUnfinished = async () => {
    if (!summary || unfinishedGoals.length === 0 || isCopying) return;

    const attemptId = ++copyAttemptRef.current;
    const targetSessionId = summary.sessionId;
    const count = unfinishedGoals.length;

    setIsCopying(true);
    setCopyStatusCount(null);
    setCopyError(null);

    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(unfinishedText);
      if (
        copyAttemptRef.current !== attemptId ||
        activeSessionIdRef.current !== targetSessionId
      ) {
        return;
      }
      setCopyStatusCount(count);
    } catch {
      if (
        copyAttemptRef.current !== attemptId ||
        activeSessionIdRef.current !== targetSessionId
      ) {
        return;
      }
      setCopyError(
        'Could not access the clipboard. Select the unfinished goals below and copy them manually.',
      );
    } finally {
      if (
        copyAttemptRef.current === attemptId &&
        activeSessionIdRef.current === targetSessionId
      ) {
        setIsCopying(false);
      }
    }
  };

  return (
    <>
      {hostMessage && (
        <div
          role="note"
          className="bg-info-tint text-fg rounded-2xl p-4 text-sm flex items-start gap-3 mb-6"
        >
          <Info size={20} className="text-info shrink-0" aria-hidden="true" />
          <p className="max-w-prose break-words">{hostMessage}</p>
        </div>
      )}

      {isLoading ? (
        <div
          className="flex items-center justify-center py-24"
          role="status"
          aria-label="Loading session summary"
        >
          <LoaderCircle className="animate-spin text-primary" size={24} aria-hidden="true" />
        </div>
      ) : error ? (
        errorCode === 'SESSION_NOT_FOUND' ? (
          <Card className="space-y-2">
            <div className="flex items-start gap-3">
              <Info size={20} className="text-info shrink-0" aria-hidden="true" />
              <p className="text-sm text-fg max-w-prose">
                There is no summary for this session. You get one after spending a little time in a room.
              </p>
            </div>
          </Card>
        ) : errorCode === 'BANNED' ? (
          <Card className="space-y-2">
            <div className="flex items-start gap-3">
              <AlertCircle size={20} className="text-danger shrink-0" aria-hidden="true" />
              <p className="text-sm text-fg max-w-prose">You can no longer see this session.</p>
            </div>
          </Card>
        ) : (
          <div
            role="alert"
            className="bg-danger-tint text-fg rounded-2xl p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <AlertCircle size={20} className="text-danger shrink-0" aria-hidden="true" />
              <p className="text-sm text-fg max-w-prose break-words">{errorText(error)}</p>
            </div>
            <Button
              type="button"
              variant="soft"
              onClick={onRetry}
              className="shrink-0 self-start sm:self-center"
            >
              Try again
            </Button>
          </div>
        )
      ) : summary ? (
        <div className="space-y-6">
          {summary.endedAt === null && (
            <div className="bg-info-tint text-fg rounded-2xl p-4 text-sm flex items-start gap-3">
              <Info size={20} className="text-info shrink-0" aria-hidden="true" />
              <p className="max-w-prose">
                This session is still running, so these numbers can change.
              </p>
            </div>
          )}

          <Card className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-xl font-display font-bold text-fg break-words">
                {summary.room.title}
              </h3>
              <p className="text-xs text-fg-muted flex items-center gap-2 shrink-0">
                <Calendar size={16} aria-hidden="true" />
                <span>{formatDateLabel(summary.startedAt)}</span>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-surface-2 rounded-xl p-4 space-y-1">
                <p className="text-xs text-fg-muted flex items-center gap-2">
                  <Clock size={16} className="text-accent shrink-0" aria-hidden="true" />
                  <span>Study time</span>
                </p>
                <p className="text-2xl font-bold tabular-nums text-fg">
                  {summary.me.studyMinutes} min
                </p>
              </div>

              <div className="bg-surface-2 rounded-xl p-4 space-y-1">
                <p className="text-xs text-fg-muted flex items-center gap-2">
                  <Clock size={16} className="text-primary shrink-0" aria-hidden="true" />
                  <span>Focus time</span>
                </p>
                <p className="text-2xl font-bold tabular-nums text-fg">
                  {summary.me.focusMinutes} min
                </p>
                {summary.me.focusMinutes === 0 && (
                  <p className="text-xs text-fg-muted">
                    No focus timer ran while you were here.
                  </p>
                )}
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
                  <Target className="text-accent shrink-0" size={20} aria-hidden="true" />
                  My goals
                </h3>
                <Badge variant={allComplete ? 'success' : 'neutral'} className="tabular-nums">
                  {completedCount} of {totalCount} completed
                </Badge>
              </div>

              {totalCount === 0 ? (
                <p className="text-sm text-fg-muted">You set no goals in this session.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {goals.map((goal) => (
                    <li key={goal.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                      {goal.done ? (
                        <Check size={16} className="text-success shrink-0 mt-1" aria-hidden="true" />
                      ) : (
                        <Circle size={16} className="text-fg-subtle shrink-0 mt-1" aria-hidden="true" />
                      )}
                      <span className="sr-only">{goal.done ? 'Completed' : 'Not completed'}</span>
                      <span className="text-sm text-fg min-w-0 break-words [overflow-wrap:anywhere]">
                        {goal.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {allComplete && (
                <p className="text-sm text-fg-muted flex items-center gap-2">
                  <Check size={16} className="text-success shrink-0" aria-hidden="true" />
                  <span>All personal goals completed.</span>
                </p>
              )}

              {unfinishedGoals.length > 0 && (
                <div className="space-y-3 pt-2">
                  <Button
                    type="button"
                    variant="soft"
                    onClick={handleCopyUnfinished}
                    disabled={isCopying}
                  >
                    <Copy size={16} aria-hidden="true" />
                    Copy unfinished goals
                  </Button>

                  {copyStatusCount !== null && (
                    <div
                      role="status"
                      aria-live="polite"
                      aria-atomic="true"
                      className="bg-success-tint text-fg rounded-xl p-3 text-sm flex items-center gap-2"
                    >
                      <Check size={16} className="text-success shrink-0" aria-hidden="true" />
                      <span>
                        Copied {copyStatusCount} unfinished{' '}
                        {copyStatusCount === 1 ? 'goal' : 'goals'}.
                      </span>
                    </div>
                  )}

                  {copyError && (
                    <div className="bg-danger-tint rounded-xl p-4 space-y-3">
                      <div role="alert" className="flex items-start gap-2 text-sm text-fg">
                        <AlertCircle
                          size={16}
                          className="text-danger shrink-0 mt-1"
                          aria-hidden="true"
                        />
                        <p className="min-w-0 break-words">{copyError}</p>
                      </div>
                      <Textarea
                        readOnly
                        aria-label="Unfinished goals to copy manually"
                        value={unfinishedText}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full min-w-0 break-words [overflow-wrap:anywhere] text-sm"
                      />
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card className="space-y-4">
              <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
                <MessageSquare className="text-accent shrink-0" size={20} aria-hidden="true" />
                Room totals
              </h3>

              <div className="space-y-3">
                <div className="bg-surface-2 rounded-xl p-4 flex items-center justify-between gap-3">
                  <span className="text-sm text-fg-muted">Goals</span>
                  <span className="text-sm font-bold tabular-nums text-fg">
                    {summary.room.goalsDone} of {summary.room.goalsTotal} goals completed
                  </span>
                </div>

                <div className="bg-surface-2 rounded-xl p-4 flex items-center justify-between gap-3">
                  <span className="text-sm text-fg-muted">Questions</span>
                  <span className="text-sm font-bold tabular-nums text-fg">
                    {summary.questions.total === 0
                      ? 'No questions were asked.'
                      : `${summary.questions.answered} of ${summary.questions.total} questions answered`}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-sm text-fg-muted">
                <p className="max-w-prose">
                  A question found no answer? After the session, the person who asked can put it on
                  the board.
                </p>
                <Link
                  to="/board/mine"
                  className="inline-flex min-h-11 items-center rounded-xl px-2 font-bold text-primary hover:bg-primary-tint active:bg-primary-tint-active shrink-0"
                >
                  My questions
                </Link>
              </div>
            </Card>
          </div>

          <Card className="space-y-4">
            <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
              <Users className="text-accent shrink-0" size={20} aria-hidden="true" />
              Participants
            </h3>

            {summary.participants.length === 0 ? (
              <p className="text-sm text-fg-muted">No participants recorded for this session.</p>
            ) : (
              <ul className="divide-y divide-line">
                {summary.participants.map((participant) => {
                  const name = participant.displayName || participant.username;
                  return (
                    <li
                      key={participant.userId}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="size-10 rounded-full bg-surface-3 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-fg">
                          {participant.avatarUrl ? (
                            <img
                              src={participant.avatarUrl}
                              alt=""
                              className="size-full object-cover"
                            />
                          ) : (
                            <span aria-hidden="true">{getInitials(name)}</span>
                          )}
                        </div>
                        <span className="text-sm text-fg truncate" title={name}>
                          {name}
                        </span>
                      </div>
                      <span className="text-sm font-bold tabular-nums text-fg-muted shrink-0">
                        {participant.focusMinutes} min focused
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      ) : null}
    </>
  );
};
