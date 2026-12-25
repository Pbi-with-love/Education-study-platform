import React, { useEffect } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { LoadFailed } from '../progress';
import { BoardFilters } from './BoardFilters';
import { QuestionItem } from './QuestionItem';
import { useBoardList, useBoardTopics } from './state/useBoardList';

interface BoardListProps {
  topicId: string | undefined;
  unanswered: boolean;
  onFiltersChange: (
    next: { topicId?: string; unanswered?: boolean },
    options?: { replace?: boolean },
  ) => void;
}

export const BoardList: React.FC<BoardListProps> = ({
  topicId,
  unanswered,
  onFiltersChange,
}) => {
  const { topics, isSuccess: topicsLoaded } = useBoardTopics();
  const hasUnknownTopic =
    Boolean(topicId) && topicsLoaded && !topics.some((t) => t.id === topicId);
  const effectiveTopicId = hasUnknownTopic ? undefined : topicId;

  useEffect(() => {
    if (hasUnknownTopic) {
      onFiltersChange({ topicId: undefined, unanswered }, { replace: true });
    }
  }, [hasUnknownTopic, unanswered, onFiltersChange]);

  const { query, questions } = useBoardList({
    topicId: effectiveTopicId,
    unanswered,
  });

  const hasFilters = Boolean(effectiveTopicId || unanswered);
  const hasBackgroundReloadError =
    Boolean(query.data) && query.isError && !query.isFetchNextPageError;

  return (
    <div className="max-w-3xl space-y-6">
      <BoardFilters
        topics={topics}
        topicId={effectiveTopicId}
        unanswered={unanswered}
        onTopicChange={(nextTopicId) =>
          onFiltersChange({ topicId: nextTopicId, unanswered })
        }
        onUnansweredChange={(nextUnanswered) =>
          onFiltersChange({ topicId: effectiveTopicId, unanswered: nextUnanswered })
        }
      />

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

      {!query.data ? (
        query.isError ? (
          <LoadFailed
            message="Could not load this. Try again."
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        ) : (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted"
          >
            <Loader2 size={20} className="animate-spin text-primary" aria-hidden="true" />
            <span>Loading questions.</span>
          </div>
        )
      ) : questions.length === 0 ? (
        <Card className="space-y-4">
          <p className="text-sm text-fg-muted max-w-prose">
            {hasFilters
              ? 'No question fits these filters.'
              : 'No questions here yet. When a question finds no answer in its room, the person who asked can put it here.'}
          </p>
          {hasFilters && (
            <div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onFiltersChange({ topicId: undefined, unanswered: false })}
              >
                Clear filters
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-4">
          {questions.map((question) => (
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
            />
          ))}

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
        </div>
      )}
    </div>
  );
};
