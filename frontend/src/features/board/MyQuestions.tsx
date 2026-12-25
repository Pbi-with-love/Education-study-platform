import React, { useRef, useState } from 'react';
import { Link } from 'react-router';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type { PublishableQuestion } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { LoadFailed } from '../progress';
import { PublishDialog, type PublishDraft } from './PublishDialog';
import { QuestionItem } from './QuestionItem';
import { useLeavingRows } from './state/useLeavingRows';
import { useMyQuestions } from './state/useMyQuestions';

interface MyQuestionsProps {
  myDisplayName: string;
}

function formatAskedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export const MyQuestions: React.FC<MyQuestionsProps> = ({ myDisplayName }) => {
  const {
    publishableQuery,
    mineQuery,
    publishable,
    published,
    topics,
    topicsError,
    topicsFetching,
    refetchTopics,
    publish,
  } = useMyQuestions();

  const [activeQuestion, setActiveQuestion] = useState<PublishableQuestion | null>(null);
  const [drafts, setDrafts] = useState<Record<string, PublishDraft>>({});
  const [publishNotice, setPublishNotice] = useState('');
  const [liveStatus, setLiveStatus] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const rows = useLeavingRows(
    publishable.map((q) => q.questionId),
    setLiveStatus,
  );

  function openPublish(question: PublishableQuestion, opener: HTMLButtonElement) {
    triggerRef.current = opener;
    setDrafts((prev) => {
      if (prev[question.questionId]) return prev;
      return {
        ...prev,
        [question.questionId]: {
          body: question.body,
          topicId: question.topic?.id ?? '',
        },
      };
    });
    setActiveQuestion(question);
  }

  const currentDraft: PublishDraft = activeQuestion
    ? (drafts[activeQuestion.questionId] ?? {
        body: activeQuestion.body,
        topicId: activeQuestion.topic?.id ?? '',
      })
    : { body: '', topicId: '' };

  async function handlePublishSubmit(payload: {
    questionId: string;
    body: string;
    topicId: string;
  }) {
    rows.expect(payload.questionId, 'It is on the board.');
    const res = await publish(payload);
    if (res.ok) {
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[payload.questionId];
        return next;
      });
      const notice = res.differentText
        ? 'It was on the board already, with this text. To change it, withdraw it and publish again.'
        : 'It is on the board.';
      setPublishNotice(notice);
      setLiveStatus(notice);
      return { ok: true as const };
    }
    rows.keep(payload.questionId);
    return { ok: false as const, message: res.message };
  }

  const publishableReloadFailed = Boolean(publishableQuery.data) && publishableQuery.isError;
  const mineReloadFailed =
    Boolean(mineQuery.data) && mineQuery.isError && !mineQuery.isFetchNextPageError;

  return (
    <div className="max-w-3xl">
      <div role="status" aria-live="polite">
        {publishNotice && (
          <div className="mb-6 rounded-2xl bg-success-tint px-4 py-3 text-sm text-fg flex items-start gap-2">
            <CheckCircle2 size={18} className="text-success shrink-0 mt-1" aria-hidden="true" />
            <span>{publishNotice}</span>
          </div>
        )}
        {!publishNotice && liveStatus && <span className="sr-only">{liveStatus}</span>}
      </div>

      <div className="space-y-8 md:space-y-12">
        <section ref={rows.panelRef} tabIndex={-1} className="space-y-4">
        <h3 className="text-xl font-display font-bold text-fg">Not on the board</h3>

        {publishableReloadFailed && (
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
              disabled={publishableQuery.isFetching}
              onClick={() => void publishableQuery.refetch()}
            >
              Try again
            </Button>
          </div>
        )}

        {!publishableQuery.data ? (
          publishableQuery.isError ? (
            <LoadFailed
              message="Could not load this. Try again."
              onRetry={() => void publishableQuery.refetch()}
              isRetrying={publishableQuery.isFetching}
            />
          ) : (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-8 text-sm text-fg-muted"
            >
              <Loader2 size={20} className="animate-spin text-primary" aria-hidden="true" />
              <span>Loading questions.</span>
            </div>
          )
        ) : publishable.length === 0 ? (
          <Card>
            <p className="text-sm text-fg-muted max-w-prose">
              Nothing to put on the board. A question shows up here when its session has ended and
              no answer was accepted.
            </p>
          </Card>
        ) : (
          <div className="space-y-4">
            {publishable.map((item) => (
              <div key={item.questionId} data-row>
                <Card className="space-y-4">
                  <p className="text-base text-fg whitespace-pre-wrap [overflow-wrap:anywhere] max-w-prose">
                    {item.body}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                    <span>Asked on {formatAskedDate(item.askedAt)}</span>
                    {item.room && (
                      <>
                        <span>in</span>
                        <Link
                          to={`/rooms/${encodeURIComponent(item.room.slug)}`}
                          className="font-bold text-fg hover:text-primary hover:underline"
                        >
                          {item.room.title}
                        </Link>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{item.isAnonymous ? 'Asked anonymously' : 'Asked with your name'}</span>
                  </div>
                  <div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={(e) => openPublish(item, e.currentTarget)}
                    >
                      Put on the board
                    </Button>
                  </div>
                </Card>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h3 className="text-xl font-display font-bold text-fg">On the board</h3>

        {mineReloadFailed && (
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
              disabled={mineQuery.isFetching}
              onClick={() => void mineQuery.refetch()}
            >
              Try again
            </Button>
          </div>
        )}

        {!mineQuery.data ? (
          mineQuery.isError ? (
            <LoadFailed
              message="Could not load this. Try again."
              onRetry={() => void mineQuery.refetch()}
              isRetrying={mineQuery.isFetching}
            />
          ) : (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-8 text-sm text-fg-muted"
            >
              <Loader2 size={20} className="animate-spin text-primary" aria-hidden="true" />
              <span>Loading questions.</span>
            </div>
          )
        ) : published.length === 0 ? (
          <Card>
            <p className="text-sm text-fg-muted max-w-prose">
              None of your questions is on the board.
            </p>
          </Card>
        ) : (
          <div className="space-y-4">
            {published.map((question) => (
              <QuestionItem
                key={question.id}
                id={question.id}
                body={question.body}
                topic={question.topic}
                isAnonymous={question.isAnonymous}
                author={question.author}
                publishedAt={question.publishedAt}
                answerCount={question.answerCount}
                hasAcceptedAnswer={question.acceptedAnswer !== null}
                isCovered={question.isCovered}
                folded
                extraMeta={question.isAnonymous ? 'Others see: Anonymous' : undefined}
              />
            ))}

            {mineQuery.isFetchNextPageError ? (
              <LoadFailed
                message="Could not load this. Try again."
                onRetry={() => void mineQuery.fetchNextPage()}
                isRetrying={mineQuery.isFetchingNextPage}
              />
            ) : (
              mineQuery.hasNextPage && (
                <div>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={mineQuery.isFetchingNextPage}
                    onClick={() => void mineQuery.fetchNextPage()}
                  >
                    {mineQuery.isFetchingNextPage ? 'Loading...' : 'Load more'}
                  </Button>
                </div>
              )
            )}
          </div>
        )}
        </section>
      </div>

      <PublishDialog
        open={activeQuestion !== null}
        question={activeQuestion}
        topics={topics}
        topicsError={topicsError}
        topicsFetching={topicsFetching}
        onRetryTopics={refetchTopics}
        myDisplayName={myDisplayName}
        draft={currentDraft}
        onDraftChange={(next) => {
          if (!activeQuestion) return;
          setDrafts((prev) => ({ ...prev, [activeQuestion.questionId]: next }));
        }}
        onSubmit={handlePublishSubmit}
        onClose={() => setActiveQuestion(null)}
        onAfterCloseFocus={() => {
          if (triggerRef.current?.isConnected) triggerRef.current.focus();
          else rows.refocus();
        }}
      />
    </div>
  );
};
