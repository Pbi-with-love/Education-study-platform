import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type {
  BoardAnswer,
  BoardDetailResponse,
  BoardPublish,
  BoardQuestion,
  BoardQuestionsResponse,
  BoardReportPayload,
  PublishableQuestion,
} from '@nexus/contracts';
import { http } from '../lib/http';

export const BOARD_QUERY_KEY = ['board'] as const;

export interface BoardListFilters {
  topicId?: string;
  unanswered?: boolean;
}

export const boardListQueryKey = (filters: BoardListFilters) =>
  ['board', 'list', { topicId: filters.topicId ?? null, unanswered: Boolean(filters.unanswered) }] as const;

export const BOARD_MINE_QUERY_KEY = ['board', 'mine'] as const;
export const BOARD_PUBLISHABLE_QUERY_KEY = ['board', 'publishable'] as const;
export const boardQuestionQueryKey = (id: string) => ['board', 'question', id] as const;

export function getBoardQuestions(params: {
  topicId?: string;
  unanswered?: boolean;
  mine?: boolean;
  before?: string;
}): Promise<BoardQuestionsResponse> {
  const query = new URLSearchParams();
  if (params.topicId) query.set('topicId', params.topicId);
  if (params.unanswered) query.set('unanswered', 'true');
  if (params.mine) query.set('mine', 'true');
  if (params.before) query.set('before', params.before);
  const qs = query.toString();
  return http<BoardQuestionsResponse>(qs ? `/api/board/questions?${qs}` : '/api/board/questions');
}

export function getBoardQuestion(id: string, before?: string): Promise<BoardDetailResponse> {
  const base = `/api/board/questions/${encodeURIComponent(id)}`;
  const path = before ? `${base}?before=${encodeURIComponent(before)}` : base;
  return http<BoardDetailResponse>(path);
}

export function getPublishableQuestions(): Promise<{ ok: true; questions: PublishableQuestion[] }> {
  return http<{ ok: true; questions: PublishableQuestion[] }>('/api/board/publishable');
}

export function publishBoardQuestion(
  payload: BoardPublish,
): Promise<{ ok: true; question: BoardQuestion }> {
  return http<{ ok: true; question: BoardQuestion }>('/api/board/questions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function withdrawBoardQuestion(id: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/board/questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function answerBoardQuestion(
  id: string,
  body: string,
): Promise<{ ok: true; answer: BoardAnswer }> {
  return http<{ ok: true; answer: BoardAnswer }>(
    `/api/board/questions/${encodeURIComponent(id)}/answers`,
    {
      method: 'POST',
      body: JSON.stringify({ body }),
    },
  );
}

export function acceptBoardAnswer(
  id: string,
  answerId: string,
): Promise<{ ok: true; question: BoardQuestion }> {
  return http<{ ok: true; question: BoardQuestion }>(
    `/api/board/questions/${encodeURIComponent(id)}/accepted`,
    {
      method: 'PUT',
      body: JSON.stringify({ answerId }),
    },
  );
}

export function deleteBoardAnswer(id: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/board/answers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function reportBoardContent(payload: BoardReportPayload): Promise<{ ok: true }> {
  return http<{ ok: true }>('/api/reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function boardListQueryOptions(filters: BoardListFilters) {
  return infiniteQueryOptions({
    queryKey: boardListQueryKey(filters),
    queryFn: ({ pageParam }) =>
      getBoardQuestions({
        topicId: filters.topicId,
        unanswered: filters.unanswered,
        before: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

export const boardMineQueryOptions = infiniteQueryOptions({
  queryKey: BOARD_MINE_QUERY_KEY,
  queryFn: ({ pageParam }) => getBoardQuestions({ mine: true, before: pageParam }),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
});

export const boardPublishableQueryOptions = queryOptions({
  queryKey: BOARD_PUBLISHABLE_QUERY_KEY,
  queryFn: getPublishableQuestions,
});

export function boardQuestionQueryOptions(id: string) {
  return infiniteQueryOptions({
    queryKey: boardQuestionQueryKey(id),
    queryFn: ({ pageParam }) => getBoardQuestion(id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}
