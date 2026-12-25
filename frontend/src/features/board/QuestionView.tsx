import React, { useRef, useState } from 'react';
import { Link } from 'react-router';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import type { BoardAnswer } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog, type ConfirmResult } from '../../components/ui/confirm-dialog';
import { ReportDialog, type ReportTarget } from '../chat';
import { LoadFailed } from '../progress';
import { AnswerForm } from './AnswerForm';
import { AnswerItem } from './AnswerItem';
import { BoardMenu, type BoardMenuItem } from './BoardMenu';
import { QuestionItem } from './QuestionItem';
import {
  BOARD_REPORT_PRIVACY_TEXT,
  menuForAnswer,
  questionMenu,
  withdrawText,
} from './rules';
import { useBoardQuestion } from './state/useBoardQuestion';
import { useLeavingRows } from './state/useLeavingRows';

interface QuestionViewProps {
  id: string;
  onWithdrawn: () => void;
}

type ConfirmState =
  | { kind: 'withdraw' }
  | { kind: 'delete'; answer: BoardAnswer }
  | { kind: 'remove'; answer: BoardAnswer }
  | null;

type ReportState =
  | { kind: 'question'; id: string; target: ReportTarget }
  | { kind: 'answer'; id: string; target: ReportTarget }
  | null;

export const QuestionView: React.FC<QuestionViewProps> = ({ id, onWithdrawn }) => {
  const {
    validId,
    query,
    question,
    acceptedAnswer,
    otherAnswers,
    allLoadedAnswers,
    submitAnswer,
    acceptAnswer,
    removeAnswer,
    withdrawQuestion,
    submitReport,
  } = useBoardQuestion(id);

  const [draft, setDraft] = useState('');
  const [answerError, setAnswerError] = useState('');
  const [actionError, setActionError] = useState('');
  const [liveStatus, setLiveStatus] = useState('');
  const [isSubmittingAnswer, setIsSubmittingAnswer] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [reportState, setReportState] = useState<ReportState>(null);

  const answerInFlightRef = useRef(false);
  const actionInFlightRef = useRef(false);
  const dialogTriggerRef = useRef<HTMLButtonElement | null>(null);
  const acceptedSectionRef = useRef<HTMLElement | null>(null);

  const rows = useLeavingRows(
    allLoadedAnswers.map((a) => a.id),
    setLiveStatus,
  );

  const queryErrorCode =
    query.error && typeof query.error === 'object' && 'code' in query.error
      ? (query.error as { code?: string }).code
      : undefined;

  if (!validId || queryErrorCode === 'QUESTION_NOT_FOUND') {
    return (
      <div className="max-w-3xl space-y-6">
        <Card className="space-y-4">
          <p className="text-sm text-fg max-w-prose">We could not find this question.</p>
          <div>
            <Link
              to="/board"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-control bg-surface-2 px-4 py-2 text-base font-bold text-fg hover:bg-surface-2-hover active:bg-surface-2-active"
            >
              Back to board
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (!question) {
    if (query.isError) {
      return (
        <div className="max-w-3xl space-y-6">
          <LoadFailed
            message="Could not load this. Try again."
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        </div>
      );
    }
    return (
      <div
        role="status"
        className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted"
      >
        <Loader2 size={20} className="animate-spin text-primary" aria-hidden="true" />
        <span>Loading question.</span>
      </div>
    );
  }

  const hasMyAnswer = allLoadedAnswers.some((a) => a.isMine);
  const qMenu = questionMenu(question);

  async function handlePostAnswer() {
    if (answerInFlightRef.current) return;
    answerInFlightRef.current = true;
    setIsSubmittingAnswer(true);
    setAnswerError('');
    try {
      const res = await submitAnswer(draft.trim());
      if (res.ok) {
        setDraft('');
        setLiveStatus('Answer posted.');
      } else {
        setAnswerError(res.message);
      }
    } finally {
      answerInFlightRef.current = false;
      setIsSubmittingAnswer(false);
    }
  }

  async function handleAccept(answerId: string) {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setBusyAction(true);
    setActionError('');
    try {
      const res = await acceptAnswer(answerId);
      if (res.ok) {
        setLiveStatus('Accepted answer updated.');
        requestAnimationFrame(() => {
          const target =
            acceptedSectionRef.current?.querySelector<HTMLElement>('button:not(:disabled)') ??
            acceptedSectionRef.current;
          target?.focus();
        });
      } else {
        setActionError(res.message);
      }
    } finally {
      actionInFlightRef.current = false;
      setBusyAction(false);
    }
  }

  async function handleConfirm(): Promise<ConfirmResult> {
    if (!confirmState || actionInFlightRef.current) return { ok: true };
    actionInFlightRef.current = true;
    setBusyAction(true);
    setActionError('');
    try {
      if (confirmState.kind === 'withdraw') {
        const res = await withdrawQuestion();
        if (res.ok) {
          onWithdrawn();
          return { ok: true };
        }
        return { ok: false, message: res.message };
      }

      const targetAnswer = confirmState.answer;
      const isDeleteMine = confirmState.kind === 'delete';
      rows.expect(targetAnswer.id, isDeleteMine ? 'Answer deleted.' : 'Answer removed.');
      const res = await removeAnswer(targetAnswer.id);
      if (res.ok) {
        if (isDeleteMine) {
          setDraft(targetAnswer.body);
          setLiveStatus('Answer deleted.');
        } else {
          setLiveStatus('Answer removed.');
        }
        return { ok: true };
      }
      if (res.code === 'ANSWER_NOT_FOUND') {
        setActionError(res.message);
        return { ok: true };
      }
      rows.keep(targetAnswer.id);
      return { ok: false, message: res.message };
    } finally {
      actionInFlightRef.current = false;
      setBusyAction(false);
    }
  }

  const questionMenuItems: BoardMenuItem[] = qMenu.actions.map((action) => ({
    id: action.id,
    label: action.label,
    destructive: action.destructive,
    opensDialog: action.opensDialog,
    onSelect: (triggerEl) => {
      dialogTriggerRef.current = triggerEl;
      if (action.id === 'withdraw') {
        setConfirmState({ kind: 'withdraw' });
      } else {
        setReportState({
          kind: 'question',
          id: question.id,
          target: {
            targetType: 'question',
            targetId: question.id,
            title: 'Report question',
            previewText: question.isCovered ? 'Reported by several people.' : question.body,
          },
        });
      }
    },
  }));

  function buildAnswerMenu(answer: BoardAnswer) {
    if (!question) return null;
    const actions = menuForAnswer(answer, question);
    const authorName = answer.author.displayName || 'Deleted user';
    const items: BoardMenuItem[] = actions.map((action) => ({
      id: action.id,
      label: action.label,
      destructive: action.destructive,
      opensDialog: action.opensDialog,
      onSelect: (triggerEl) => {
        dialogTriggerRef.current = triggerEl;
        if (action.id === 'accept') {
          void handleAccept(answer.id);
        } else if (action.id === 'delete') {
          setConfirmState({ kind: 'delete', answer });
        } else if (action.id === 'remove') {
          setConfirmState({ kind: 'remove', answer });
        } else if (action.id === 'report') {
          setReportState({
            kind: 'answer',
            id: answer.id,
            target: {
              targetType: 'message',
              targetId: answer.id,
              title: 'Report answer',
              previewText: answer.isCovered ? 'Reported by several people.' : answer.body,
            },
          });
        }
      },
    }));

    return (
      <BoardMenu
        label={`Options for the answer by ${authorName}`}
        items={items}
        disabled={busyAction}
      />
    );
  }

  const confirmMeta =
    confirmState?.kind === 'withdraw'
      ? {
          title: 'Withdraw question?',
          text: withdrawText(question.answerCount),
          confirmLabel: 'Withdraw question',
          busyLabel: 'Withdrawing...',
        }
      : confirmState?.kind === 'delete'
        ? {
            title: 'Delete my answer?',
            text: 'Your answer is erased for everyone.',
            confirmLabel: 'Delete my answer',
            busyLabel: 'Deleting...',
          }
        : confirmState?.kind === 'remove'
          ? {
              title: 'Remove answer?',
              text: `${confirmState.answer.author.displayName || 'Deleted user'}'s answer is gone for everyone, and they can't answer this question again. They are not told.`,
              confirmLabel: 'Remove answer',
              busyLabel: 'Removing...',
            }
          : null;

  const hasBackgroundReloadError = query.isError && !query.isFetchNextPageError;

  return (
    <div className="max-w-3xl space-y-8">
      <div role="status" aria-live="polite" className="sr-only">
        {liveStatus}
      </div>

      {hasBackgroundReloadError && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex flex-wrap items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
            <span>Could not load this. Try again.</span>
          </span>
          <Button
            type="button"
            variant="secondary"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Try again
          </Button>
        </div>
      )}

      <div>
        <Link
          to="/board"
          className="-ml-3 inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to board</span>
        </Link>
      </div>

      <QuestionItem
        id={question.id}
        body={question.body}
        topic={question.topic}
        isAnonymous={question.isAnonymous}
        author={question.author}
        publishedAt={question.publishedAt}
        answerCount={question.answerCount}
        hasAcceptedAnswer={false}
        isCovered={question.isCovered}
        folded={false}
        menu={
          <BoardMenu
            label="Options for this question"
            note={qMenu.note}
            items={questionMenuItems}
            disabled={busyAction}
          />
        }
      />

      {actionError && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
        >
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      <div ref={rows.panelRef} tabIndex={-1} className="space-y-8">
        {acceptedAnswer && (
          <section
            ref={acceptedSectionRef}
            tabIndex={-1}
            aria-label="Accepted answer"
            className="space-y-4"
          >
            <div data-row>
              <AnswerItem
                answer={acceptedAnswer}
                isAcceptedSection
                menu={buildAnswerMenu(acceptedAnswer)}
              />
            </div>
          </section>
        )}

        {(!acceptedAnswer ||
          otherAnswers.length > 0 ||
          query.hasNextPage ||
          query.isFetchNextPageError) && (
          <section className="space-y-4">
            <h3 className="text-xl font-display font-bold text-fg">
              {acceptedAnswer ? 'Other answers' : 'Answers'}
            </h3>

            {otherAnswers.length === 0 ? (
              !acceptedAnswer && (
                <Card>
                  <p className="text-sm text-fg-muted max-w-prose">No answers yet.</p>
                </Card>
              )
            ) : (
              <div className="space-y-4">
                {otherAnswers.map((answer) => (
                  <div key={answer.id} data-row>
                    <AnswerItem answer={answer} menu={buildAnswerMenu(answer)} />
                  </div>
                ))}
              </div>
            )}

            {query.isFetchNextPageError ? (
              <LoadFailed
                message="Could not load this. Try again."
                onRetry={() => void query.fetchNextPage()}
                isRetrying={query.isFetchingNextPage}
              />
            ) : (
              query.hasNextPage && (
                <div>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                  >
                    {query.isFetchingNextPage ? 'Loading...' : 'Load more'}
                  </Button>
                </div>
              )
            )}
          </section>
        )}
      </div>

      <section className="space-y-4">
        <AnswerForm
          isAnonymous={question.isAnonymous}
          hasMyAnswer={hasMyAnswer}
          value={draft}
          onChange={setDraft}
          onSubmit={handlePostAnswer}
          error={answerError}
          isSubmitting={isSubmittingAnswer}
        />
      </section>

      <ConfirmDialog
        open={confirmMeta !== null}
        title={confirmMeta?.title ?? ''}
        text={confirmMeta?.text}
        confirmLabel={confirmMeta?.confirmLabel ?? 'Confirm'}
        busyLabel={confirmMeta?.busyLabel ?? 'Working...'}
        destructive
        onConfirm={handleConfirm}
        onClose={() => setConfirmState(null)}
        onAfterCloseFocus={() => {
          if (dialogTriggerRef.current?.isConnected) dialogTriggerRef.current.focus();
          else rows.refocus();
        }}
      />

      <ReportDialog
        open={reportState !== null}
        boardQuestionId={reportState?.kind === 'question' ? reportState.id : undefined}
        boardAnswerId={reportState?.kind === 'answer' ? reportState.id : undefined}
        privacyText={BOARD_REPORT_PRIVACY_TEXT}
        target={reportState?.target ?? null}
        onSubmitBoard={submitReport}
        onClose={() => setReportState(null)}
        onAfterCloseFocus={() => {
          if (dialogTriggerRef.current?.isConnected) dialogTriggerRef.current.focus();
        }}
      />
    </div>
  );
};
