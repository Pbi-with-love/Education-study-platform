import type { Page } from '@playwright/test';
import type { BoardAnswer, BoardQuestion, PublishableQuestion } from '@nexus/contracts';
import {
  BOARD_A1_ID,
  BOARD_A2_ID,
  BOARD_Q1_ID,
  BOARD_Q2_ID,
  BOARD_Q3_ID,
  TOPIC_DP_ID,
  TOPIC_GRAPHS_ID,
  boardTopics,
  contributorMaya,
  contributorMe,
  contributorSam,
  makeBoardAnswer,
  makeBoardQuestion,
  makePublishableQuestion,
} from '../../tests/helpers/board';

export interface BoardState {
  questions: BoardQuestion[];
  answersByQuestion: Record<string, BoardAnswer[]>;
  publishable: PublishableQuestion[];
}

export const LONG_BOARD_NAME = 'Alexandria'.repeat(6).slice(0, 60);
export const LONG_QUESTION_TEXT = 'Q'.repeat(1000);
export const LONG_ANSWER_TEXT = 'A'.repeat(4000);

export function emptyBoardState(over: Partial<BoardState> = {}): BoardState {
  return {
    questions: [],
    answersByQuestion: {},
    publishable: [],
    ...over,
  };
}

export function filledBoardState(): BoardState {
  const accepted = makeBoardAnswer({
    id: BOARD_A1_ID,
    body: 'Dijkstra assumes edge weights are non-negative so once a node is popped from the priority queue, its shortest path is final.\n\nUse Bellman-Ford when negative weights are possible.',
    author: contributorMaya,
    isAccepted: true,
    isMine: false,
  });
  const second = makeBoardAnswer({
    id: BOARD_A2_ID,
    body: 'You can also reweight edges with Johnson algorithm if you need all-pairs shortest paths.',
    author: contributorSam,
    isAccepted: false,
    isMine: false,
  });

  const q1 = makeBoardQuestion({
    id: BOARD_Q1_ID,
    body: 'Why does Dijkstra fail with negative edge weights even when there are no negative cycles?',
    topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
    isAnonymous: false,
    author: contributorMaya,
    answerCount: 2,
    acceptedAnswer: accepted,
    isMine: false,
  });
  const q2 = makeBoardQuestion({
    id: BOARD_Q2_ID,
    body: 'How do you recognize when a dynamic programming state needs a bitmask versus an interval?',
    topic: { id: TOPIC_DP_ID, name: 'Dynamic Programming' },
    isAnonymous: true,
    author: null,
    answerCount: 0,
    acceptedAnswer: null,
    isMine: true,
  });
  const q3 = makeBoardQuestion({
    id: BOARD_Q3_ID,
    body: 'Reported question hidden until clicked.',
    topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
    isAnonymous: false,
    author: contributorSam,
    answerCount: 1,
    acceptedAnswer: null,
    isMine: false,
    isCovered: true,
  });

  const pub1 = makePublishableQuestion({
    questionId: '44444444-4444-4444-8444-444444444444',
    body: 'When should I choose topological sort over Kahn algorithm in practice?',
    isAnonymous: true,
    topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
    room: { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' },
  });
  const pub2 = makePublishableQuestion({
    questionId: '55555555-5555-4555-8555-555555555555',
    body: 'What is the cleanest way to reconstruct the path in bottom-up DP?',
    isAnonymous: false,
    topic: { id: TOPIC_DP_ID, name: 'Dynamic Programming' },
    room: null,
  });

  return {
    questions: [q1, q2, q3],
    answersByQuestion: {
      [BOARD_Q1_ID]: [accepted, second],
      [BOARD_Q2_ID]: [],
      [BOARD_Q3_ID]: [second],
    },
    publishable: [pub1, pub2],
  };
}

export function longBoardState(): BoardState {
  const longAuthor = {
    userId: 'user-long',
    displayName: LONG_BOARD_NAME,
    avatarUrl: null,
  };
  const answers: BoardAnswer[] = Array.from({ length: 45 }, (_, i) =>
    makeBoardAnswer({
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i + 1).padStart(12, '0')}`,
      body: i === 0 ? LONG_ANSWER_TEXT : `Detailed explanation number ${i + 1} for this board question.`,
      author: i === 0 ? longAuthor : contributorSam,
      isAccepted: i === 0,
      isMine: false,
    }),
  );
  const longQ = makeBoardQuestion({
    id: BOARD_Q1_ID,
    body: LONG_QUESTION_TEXT,
    topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
    isAnonymous: false,
    author: longAuthor,
    answerCount: 45,
    acceptedAnswer: answers[0],
    isMine: true,
  });
  const longPub = makePublishableQuestion({
    questionId: '66666666-6666-4666-8666-666666666666',
    body: LONG_QUESTION_TEXT,
    isAnonymous: true,
    topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
    room: { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' },
  });
  return {
    questions: [longQ],
    answersByQuestion: { [BOARD_Q1_ID]: answers },
    publishable: [longPub],
  };
}

export async function installBoardMock(
  page: Page,
  state: BoardState = emptyBoardState(),
  { withTopics = true } = {},
) {
  let answerSeq = 100;

  // installMockApi already answers topics; only board tests replace them.
  if (withTopics) await page.route('http://127.0.0.1:4999/api/topics', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': 'http://127.0.0.1:3100',
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify({ ok: true, topics: boardTopics }),
    }),
  );

  await page.route('http://127.0.0.1:4999/api/board/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method().toUpperCase();
    const pathname = url.pathname;

    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify(body),
      });

    if (method === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
          'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
          'access-control-allow-headers': 'Content-Type,Authorization',
        },
      });
    }

    if (method === 'GET' && pathname === '/api/board/publishable') {
      return json(200, { ok: true, questions: state.publishable });
    }

    if (method === 'GET' && pathname === '/api/board/questions') {
      const topicId = url.searchParams.get('topicId');
      const unanswered = url.searchParams.get('unanswered') === 'true';
      const mine = url.searchParams.get('mine') === 'true';
      let list = [...state.questions];
      if (topicId) list = list.filter((q) => q.topic.id === topicId);
      if (unanswered) list = list.filter((q) => q.answerCount === 0);
      if (mine) list = list.filter((q) => q.isMine);
      return json(200, { ok: true, questions: list, nextCursor: null });
    }

    if (method === 'POST' && pathname === '/api/board/questions') {
      const body = req.postDataJSON() as { questionId: string; body: string; topicId: string };
      const pub = state.publishable.find((p) => p.questionId === body.questionId);
      const topic = boardTopics.find((t) => t.id === body.topicId) ?? {
        id: body.topicId,
        name: pub?.topic?.name ?? 'Graphs',
      };
      const created = makeBoardQuestion({
        id: body.questionId,
        body: body.body,
        topic: { id: topic.id, name: topic.name },
        isAnonymous: pub?.isAnonymous ?? false,
        author: pub?.isAnonymous ? null : contributorMe,
        answerCount: 0,
        acceptedAnswer: null,
        isMine: true,
      });
      state.publishable = state.publishable.filter((p) => p.questionId !== body.questionId);
      state.questions = [created, ...state.questions.filter((q) => q.id !== created.id)];
      state.answersByQuestion[created.id] = state.answersByQuestion[created.id] ?? [];
      return json(201, { ok: true, question: created });
    }

    const qMatch = /^\/api\/board\/questions\/([^/]+)$/.exec(pathname);
    if (qMatch && method === 'GET') {
      const id = decodeURIComponent(qMatch[1]);
      const q = state.questions.find((item) => item.id === id);
      if (!q) return json(404, { ok: false, code: 'QUESTION_NOT_FOUND', message: 'Not found.' });
      const all = state.answersByQuestion[id] ?? [];
      return json(200, { ok: true, question: q, answers: all, nextCursor: null });
    }

    if (qMatch && method === 'DELETE') {
      const id = decodeURIComponent(qMatch[1]);
      state.questions = state.questions.filter((item) => item.id !== id);
      delete state.answersByQuestion[id];
      return json(200, { ok: true });
    }

    const ansMatch = /^\/api\/board\/questions\/([^/]+)\/answers$/.exec(pathname);
    if (ansMatch && method === 'POST') {
      const id = decodeURIComponent(ansMatch[1]);
      const q = state.questions.find((item) => item.id === id);
      if (!q) return json(404, { ok: false, code: 'QUESTION_NOT_FOUND', message: 'Not found.' });
      const payload = req.postDataJSON() as { body: string };
      answerSeq += 1;
      const ans = makeBoardAnswer({
        id: `dddddddd-dddd-4ddd-8ddd-${String(answerSeq).padStart(12, '0')}`,
        body: payload.body,
        author: contributorMe,
        isMine: true,
        isAccepted: false,
      });
      state.answersByQuestion[id] = [ans, ...(state.answersByQuestion[id] ?? [])];
      q.answerCount = state.answersByQuestion[id].length;
      return json(201, { ok: true, answer: ans });
    }

    const accMatch = /^\/api\/board\/questions\/([^/]+)\/accepted$/.exec(pathname);
    if (accMatch && method === 'PUT') {
      const id = decodeURIComponent(accMatch[1]);
      const q = state.questions.find((item) => item.id === id);
      if (!q) return json(404, { ok: false, code: 'QUESTION_NOT_FOUND', message: 'Not found.' });
      const { answerId } = req.postDataJSON() as { answerId: string };
      const list = state.answersByQuestion[id] ?? [];
      for (const a of list) a.isAccepted = a.id === answerId;
      q.acceptedAnswer = list.find((a) => a.id === answerId) ?? null;
      return json(200, { ok: true, question: q });
    }

    const delAnsMatch = /^\/api\/board\/answers\/([^/]+)$/.exec(pathname);
    if (delAnsMatch && method === 'DELETE') {
      const ansId = decodeURIComponent(delAnsMatch[1]);
      for (const q of state.questions) {
        const list = state.answersByQuestion[q.id] ?? [];
        if (list.some((a) => a.id === ansId)) {
          state.answersByQuestion[q.id] = list.filter((a) => a.id !== ansId);
          q.answerCount = state.answersByQuestion[q.id].length;
          if (q.acceptedAnswer?.id === ansId) q.acceptedAnswer = null;
        }
      }
      return json(200, { ok: true });
    }

    return json(404, { ok: false, message: `Unmocked board endpoint: ${method} ${pathname}` });
  });

  return state;
}
