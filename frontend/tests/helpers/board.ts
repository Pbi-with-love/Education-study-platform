import type {
  BoardAnswer,
  BoardDetailResponse,
  BoardQuestion,
  BoardQuestionsResponse,
  Contributor,
  PublishableQuestion,
} from '@nexus/contracts';
import { fixtureOtherUser, fixtureUser } from './fixtures';

export const BOARD_Q1_ID = '11111111-1111-4111-8111-111111111111';
export const BOARD_Q2_ID = '22222222-2222-4222-8222-222222222222';
export const BOARD_Q3_ID = '33333333-3333-4333-8333-333333333333';
export const BOARD_A1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const BOARD_A2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const BOARD_A3_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
export const TOPIC_GRAPHS_ID = '10000000-0000-4000-8000-000000000001';
export const TOPIC_DP_ID = '10000000-0000-4000-8000-000000000002';
export const TOPIC_OTHER_ID = '10000000-0000-4000-8000-000000000099';

export const boardTopics = [
  {
    id: TOPIC_GRAPHS_ID,
    slug: 'graphs',
    name: 'Graphs',
    category: 'programming',
    levelHint: 'intermediate',
  },
  {
    id: TOPIC_DP_ID,
    slug: 'dynamic-programming',
    name: 'Dynamic Programming',
    category: 'programming',
    levelHint: 'advanced',
  },
];

export const contributorMe: Contributor = {
  userId: fixtureUser.id,
  displayName: fixtureUser.displayName,
  avatarUrl: fixtureUser.avatarUrl,
};

export const contributorMaya: Contributor = {
  userId: fixtureOtherUser.id,
  displayName: fixtureOtherUser.displayName,
  avatarUrl: fixtureOtherUser.avatarUrl,
};

export const contributorSam: Contributor = {
  userId: 'user-3',
  displayName: 'Sam Lee',
  avatarUrl: null,
};

export const contributorDeleted: Contributor = {
  userId: null,
  displayName: 'Deleted user',
  avatarUrl: null,
};

export function makeBoardAnswer(overrides: Partial<BoardAnswer> = {}): BoardAnswer {
  return {
    id: BOARD_A1_ID,
    body: 'Use a priority queue with a visited set.',
    author: contributorMaya,
    createdAt: '2026-12-24T12:00:00.000Z',
    isAccepted: false,
    isMine: false,
    isCovered: false,
    ...overrides,
  };
}

export function makeBoardQuestion(overrides: Partial<BoardQuestion> = {}): BoardQuestion {
  return {
    id: BOARD_Q1_ID,
    body: 'Why does Dijkstra fail with negative edge weights?',
    topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
    isAnonymous: false,
    author: contributorMaya,
    publishedAt: '2026-12-24T10:00:00.000Z',
    answerCount: 0,
    acceptedAnswer: null,
    isMine: false,
    isCovered: false,
    ...overrides,
  };
}

export function makePublishableQuestion(
  overrides: Partial<PublishableQuestion> = {},
): PublishableQuestion {
  return {
    questionId: BOARD_Q2_ID,
    body: 'When is Bellman-Ford faster in practice than Floyd-Warshall?',
    isAnonymous: false,
    askedAt: '2026-12-23T14:00:00.000Z',
    answerCount: 0,
    topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
    room: { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' },
    ...overrides,
  };
}

export const fixtureEmptyBoardList: BoardQuestionsResponse = {
  ok: true,
  questions: [],
  nextCursor: null,
};

export const fixtureEmptyPublishable = {
  ok: true,
  questions: [] as PublishableQuestion[],
};

export function makeBoardDetail(
  question: BoardQuestion = makeBoardQuestion(),
  answers: BoardAnswer[] = [],
  nextCursor: string | null = null,
): BoardDetailResponse {
  return { ok: true, question, answers, nextCursor };
}

export const defaultBoardRoutes = {
  'GET /api/board/questions': { status: 200, body: fixtureEmptyBoardList },
  'GET /api/board/questions?*': { status: 200, body: fixtureEmptyBoardList },
  'GET /api/board/publishable': { status: 200, body: fixtureEmptyPublishable },
} as const;
