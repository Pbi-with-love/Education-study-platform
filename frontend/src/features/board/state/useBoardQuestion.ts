import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { BoardAnswer, BoardDetailResponse, BoardReportPayload } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import type { HttpError } from '../../../lib/http';
import {
  BOARD_QUERY_KEY,
  acceptBoardAnswer,
  answerBoardQuestion,
  boardQuestionQueryKey,
  boardQuestionQueryOptions,
  deleteBoardAnswer,
  reportBoardContent,
  withdrawBoardQuestion,
} from '../../../services/boardService';
import { isValidUuid, uniqueById } from '../rules';
import { useFocusRefetch } from './useFocusRefetch';

export type BoardActionResult =
  | { ok: true }
  | { ok: false; code?: string; message: string };

export function useBoardQuestion(id: string) {
  const queryClient = useQueryClient();
  const validId = isValidUuid(id);
  const queryKey = boardQuestionQueryKey(id);

  const query = useInfiniteQuery({
    ...boardQuestionQueryOptions(id),
    enabled: validId,
  });
  useFocusRefetch(query.refetch, query.isFetchingNextPage, validId);

  const question = query.data?.pages[0]?.question ?? null;
  const rawAnswers = uniqueById(query.data?.pages.flatMap((p) => p.answers) ?? []);
  const acceptedAnswer = question?.acceptedAnswer ?? null;
  const otherAnswers = acceptedAnswer
    ? rawAnswers.filter((a) => a.id !== acceptedAnswer.id)
    : rawAnswers;
  const allLoadedAnswers = acceptedAnswer
    ? [acceptedAnswer, ...otherAnswers]
    : otherAnswers;

  async function submitAnswer(body: string): Promise<BoardActionResult & { answer?: BoardAnswer }> {
    await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
    try {
      const res = await answerBoardQuestion(id, body);
      await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
      queryClient.setQueryData<InfiniteData<BoardDetailResponse>>(queryKey, (prev) => {
        if (!prev || prev.pages.length === 0) return prev;
        const [first, ...rest] = prev.pages;
        return {
          ...prev,
          pages: [
            {
              ...first,
              question: {
                ...first.question,
                answerCount: first.question.answerCount + 1,
              },
              answers: [res.answer, ...first.answers.filter((a) => a.id !== res.answer.id)],
            },
            ...rest,
          ],
        };
      });
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return { ok: true, answer: res.answer };
    } catch (error) {
      const err = error as HttpError;
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return {
        ok: false,
        code: err.code,
        message: errorText(err, {
          ALREADY_ANSWERED: 'You cannot add another answer to this question.',
          RATE_LIMITED: 'You wrote many answers. Wait 10 minutes and try again.',
        }),
      };
    }
  }

  async function acceptAnswer(answerId: string): Promise<BoardActionResult> {
    await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
    try {
      const res = await acceptBoardAnswer(id, answerId);
      await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
      queryClient.setQueryData<InfiniteData<BoardDetailResponse>>(queryKey, (prev) => {
        if (!prev || prev.pages.length === 0) return prev;
        return {
          ...prev,
          pages: prev.pages.map((page, index) => ({
            ...page,
            question: index === 0 ? res.question : page.question,
            answers: page.answers.map((a) => ({
              ...a,
              isAccepted: a.id === answerId,
            })),
          })),
        };
      });
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return { ok: true };
    } catch (error) {
      const err = error as HttpError;
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return {
        ok: false,
        code: err.code,
        message: errorText(err, {
          ANSWER_NOT_FOUND: 'This answer is no longer there.',
        }),
      };
    }
  }

  async function removeAnswer(answerId: string): Promise<BoardActionResult> {
    await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
    try {
      await deleteBoardAnswer(answerId);
      await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
      queryClient.setQueryData<InfiniteData<BoardDetailResponse>>(queryKey, (prev) => {
        if (!prev || prev.pages.length === 0) return prev;
        return {
          ...prev,
          pages: prev.pages.map((page, index) => {
            const removedHere = page.answers.some((a) => a.id === answerId);
            const wasAccepted = page.question.acceptedAnswer?.id === answerId;
            return {
              ...page,
              question:
                index === 0
                  ? {
                      ...page.question,
                      answerCount: Math.max(
                        0,
                        page.question.answerCount - (removedHere || wasAccepted ? 1 : 0),
                      ),
                      acceptedAnswer: wasAccepted ? null : page.question.acceptedAnswer,
                    }
                  : page.question,
              answers: page.answers.filter((a) => a.id !== answerId),
            };
          }),
        };
      });
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return { ok: true };
    } catch (error) {
      const err = error as HttpError;
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return {
        ok: false,
        code: err.code,
        message: errorText(err, {
          ANSWER_NOT_FOUND: 'This answer is no longer there.',
        }),
      };
    }
  }

  async function withdrawQuestion(): Promise<BoardActionResult> {
    await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
    try {
      await withdrawBoardQuestion(id);
      await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY });
      queryClient.removeQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return { ok: true };
    } catch (error) {
      const err = error as HttpError;
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return {
        ok: false,
        code: err.code,
        message: errorText(err),
      };
    }
  }

  async function submitReport(payload: BoardReportPayload): Promise<BoardActionResult> {
    try {
      await reportBoardContent(payload);
      return { ok: true };
    } catch (error) {
      const err = error as HttpError;
      void queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY });
      return {
        ok: false,
        code: err.code,
        message: errorText(err, {
          ANSWER_NOT_FOUND: 'This answer is no longer there.',
          QUESTION_NOT_FOUND: 'We could not find this question.',
        }),
      };
    }
  }

  return {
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
  };
}
