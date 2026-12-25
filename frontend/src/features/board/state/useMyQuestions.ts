import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BoardPublish,
  BoardQuestion,
  BoardQuestionsResponse,
  PublishableQuestion,
} from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import type { HttpError } from '../../../lib/http';
import {
  BOARD_MINE_QUERY_KEY,
  BOARD_PUBLISHABLE_QUERY_KEY,
  BOARD_QUERY_KEY,
  boardMineQueryOptions,
  boardPublishableQueryOptions,
  publishBoardQuestion,
} from '../../../services/boardService';
import { topicsQueryOptions } from '../../../services/queries';
import { uniqueById } from '../rules';
import { useFocusRefetch } from './useFocusRefetch';

export type PublishResult =
  | { ok: true; question: BoardQuestion; differentText: boolean }
  | { ok: false; code?: string; message: string };

export function useMyQuestions() {
  const queryClient = useQueryClient();
  const publishableQuery = useQuery(boardPublishableQueryOptions);
  const mineQuery = useInfiniteQuery(boardMineQueryOptions);
  const topicsQuery = useQuery(topicsQueryOptions);

  useFocusRefetch(publishableQuery.refetch, false);
  useFocusRefetch(mineQuery.refetch, mineQuery.isFetchingNextPage);

  const publishable = publishableQuery.data?.questions ?? [];
  const published = uniqueById(mineQuery.data?.pages.flatMap((p) => p.questions) ?? []);
  const topics = topicsQuery.data?.topics ?? [];

  async function publish(payload: BoardPublish): Promise<PublishResult> {
    await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
    try {
      const res = await publishBoardQuestion(payload);
      await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });

      queryClient.setQueryData<{ ok: true; questions: PublishableQuestion[] }>(
        BOARD_PUBLISHABLE_QUERY_KEY,
        (prev) =>
          prev
            ? {
                ...prev,
                questions: prev.questions.filter((q) => q.questionId !== payload.questionId),
              }
            : prev,
      );

      queryClient.setQueryData<InfiniteData<BoardQuestionsResponse>>(
        BOARD_MINE_QUERY_KEY,
        (prev) => {
          if (!prev || prev.pages.length === 0) {
            return {
              pages: [{ ok: true, questions: [res.question], nextCursor: null }],
              pageParams: [undefined],
            };
          }
          const [first, ...rest] = prev.pages;
          return {
            ...prev,
            pages: [
              {
                ...first,
                questions: [
                  res.question,
                  ...first.questions.filter((q) => q.id !== res.question.id),
                ],
              },
              ...rest,
            ],
          };
        },
      );

      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return {
        ok: true,
        question: res.question,
        differentText: res.question.body !== payload.body,
      };
    } catch (error) {
      const err = error as HttpError;
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return {
        ok: false,
        code: err.code,
        message: errorText(err, {
          INVALID_STATE:
            "This can't go on the board now: its session is still running, or an answer was accepted.",
          QUESTION_NOT_FOUND: 'This question is no longer there.',
          RATE_LIMITED: 'You put 5 questions on the board in 24 hours. Try again later.',
        }),
      };
    }
  }

  return {
    publishableQuery,
    mineQuery,
    publishable,
    published,
    topics,
    topicsError: topicsQuery.isError,
    topicsFetching: topicsQuery.isFetching,
    refetchTopics: () => void topicsQuery.refetch(),
    publish,
  };
}
