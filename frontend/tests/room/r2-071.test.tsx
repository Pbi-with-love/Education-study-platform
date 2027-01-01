import React from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question, RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../helpers/room';
import { QuestionsPanel } from '../../src/features/room/components/questions/QuestionsPanel';
import { Toaster } from '../../src/components/ui/sonner';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

function makeQ(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    body: `Question body ${id}`,
    isAnonymous: false,
    author: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: fixtureOtherUser.avatarUrl,
    },
    createdAt: '2026-12-20T10:10:00.000Z',
    voteCount: 0,
    answerCount: 0,
    acceptedAnswer: null,
    ...overrides,
  };
}

function makeAcceptedAnswer(
  messageId: string,
  body = 'Accepted solution',
  senderName = fixtureUser.displayName,
): NonNullable<Question['acceptedAnswer']> {
  return {
    messageId,
    body,
    createdAt: '2026-12-20T10:12:00.000Z',
    senderUserId: fixtureUser.id,
    senderName,
    senderAvatarUrl: fixtureUser.avatarUrl,
  };
}

describe('Spec 071: Loaded question search inside QuestionsPanel', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    localStorage.clear();
    sessionStorage.clear();
    setAccessToken('tok-071');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
      'POST /api/rooms/room-1/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
    });
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    localStorage.clear();
    sessionStorage.clear();
    stub.restore();
  });

  async function enterRoom(
    user: ReturnType<typeof userEvent.setup>,
    snapshotOverrides: Partial<RoomSnapshot> = {},
    lurk = false,
  ) {
    render(
      <>
        <StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />
        <Toaster />
      </>,
    );
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user, { silent: lurk });
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({
        ...fixtureSnapshot,
        isLurker: lurk,
        ...snapshotOverrides,
      });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  function getQuestionIdsInOrder(qSection: HTMLElement): string[] {
    return Array.from(qSection.querySelectorAll<HTMLElement>('[data-question-id]')).map(
      (el) => el.dataset.questionId ?? '',
    );
  }

  it('provides a labelled search and clear action matching trimmed case-insensitive literal substrings and Unicode across question bodies and accepted answers', async () => {
    const user = userEvent.setup();
    const qBody = makeQ('q-dijkstra', {
      body: 'How does Dijkstra handle O(n+m) graphs?',
      voteCount: 4,
      createdAt: '2026-12-20T10:01:00.000Z',
    });
    const qAccepted = makeQ('q-bfs', {
      body: 'Shortest path in unweighted trees',
      voteCount: 2,
      createdAt: '2026-12-20T10:02:00.000Z',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('m-acc-1', 'Use a min-heap priority queue or FIFO queue.'),
    });
    const qUnicode = makeQ('q-unicode', {
      body: 'Résumé de café et графы в алгоритмах',
      voteCount: 1,
      createdAt: '2026-12-20T10:03:00.000Z',
    });

    await enterRoom(user, {
      questions: [qBody, qAccepted, qUnicode],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    expect(searchInput).toHaveValue('');
    expect(within(qSection).queryByRole('button', { name: /Clear search/i })).toBeNull();

    // Trimmed, case-insensitive question body match
    await user.type(searchInput, '   DIJKSTRA   ');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-dijkstra']);
    const clearBtn = within(qSection).getByRole('button', { name: /Clear search/i });
    expect(clearBtn).toBeVisible();

    // Clear restores all questions and hides clear button
    await user.click(clearBtn);
    expect(searchInput).toHaveValue('');
    expect(within(qSection).queryByRole('button', { name: /Clear search/i })).toBeNull();
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-dijkstra', 'q-unicode', 'q-bfs']);

    // Matches visible accepted answer text
    await user.type(searchInput, 'priority queue');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-bfs']);

    // Literal substring matching (regex metacharacters are not wildcards)
    await user.clear(searchInput);
    await user.type(searchInput, 'O(n+m)');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-dijkstra']);

    await user.clear(searchInput);
    await user.type(searchInput, '.*');
    expect(getQuestionIdsInOrder(qSection)).toEqual([]);

    // Unicode case-insensitive match
    await user.clear(searchInput);
    await user.type(searchInput, '  CAFÉ  ');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-unicode']);

    await user.clear(searchInput);
    await user.type(searchInput, 'ГРАФЫ');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-unicode']);
  });

  it('never searches identity, hidden data, unsent drafts, non-accepted answers, or unrelated messages, with zero server calls or persistence', async () => {
    const user = userEvent.setup();
    const qSecret = makeQ('q-secret-uuid-999', {
      body: 'Plain binary search question',
      author: {
        userId: 'user-hidden-42',
        displayName: 'Maya Chen',
        avatarUrl: 'https://example.com/secret-avatar.png',
      },
      answerCount: 2,
      acceptedAnswer: makeAcceptedAnswer(
        'msg-acc-secret',
        'Split the search interval in half.',
        'Alex Rivera',
      ),
    });
    const unacceptedAnswer = {
      id: 'msg-unaccepted-1',
      questionId: 'q-secret-uuid-999',
      body: 'Unaccepted hint xylophone',
      messageType: 'text',
      createdAt: '2026-12-20T10:14:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };
    const unrelatedChat = {
      id: 'msg-chat-1',
      questionId: null,
      body: 'Unrelated chat message zephyr',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };

    await enterRoom(user, {
      questions: [qSecret],
      messages: [unacceptedAnswer, unrelatedChat],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    // Create unsent ask draft and unsent per-question answer draft
    await user.type(within(qSection).getByLabelText(/Ask a question/i), 'Unsent ask draft quasar');
    const card = qSection.querySelector<HTMLElement>('[data-question-id="q-secret-uuid-999"]')!;
    await user.click(within(card).getByRole('button', { name: /2 answers/i }));
    await user.type(within(card).getByLabelText(/Write an answer/i), 'Unsent answer draft nebula');

    const callsBefore = stub.calls.length;
    const emitsBefore = fakeSocket.emitted.length;
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    const forbiddenTerms = [
      'Maya Chen',
      'Alex Rivera',
      'q-secret-uuid-999',
      'user-hidden-42',
      'xylophone',
      'zephyr',
      'quasar',
      'nebula',
    ];

    for (const term of forbiddenTerms) {
      await user.clear(searchInput);
      await user.type(searchInput, term);
      expect(getQuestionIdsInOrder(qSection), `term "${term}" should not match`).toEqual([]);
    }

    expect(stub.calls.length).toBe(callsBefore);
    expect(fakeSocket.emitted.length).toBe(emitsBefore);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('composes search with All, Open, and Resolved, shows live counts, preserves sort order, and distinguishes no match from no questions', async () => {
    const user = userEvent.setup();
    const qOpenHigh = makeQ('q-graph-open-high', {
      body: 'Graph cycle detection with DFS',
      voteCount: 6,
      createdAt: '2026-12-20T10:02:00.000Z',
    });
    const qOpenLow = makeQ('q-graph-open-low', {
      body: 'Graph coloring basics',
      voteCount: 2,
      createdAt: '2026-12-20T10:01:00.000Z',
    });
    const qResolved = makeQ('q-graph-res', {
      body: 'Tree traversal note',
      voteCount: 5,
      createdAt: '2026-12-20T10:03:00.000Z',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('m-g-res', 'A tree is an acyclic connected graph.'),
    });
    const qOther = makeQ('q-sql', {
      body: 'SQL indexing question',
      voteCount: 10,
      createdAt: '2026-12-20T10:00:00.000Z',
    });

    await enterRoom(user, {
      questions: [qOpenLow, qResolved, qOpenHigh, qOther],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    await user.type(searchInput, 'graph');

    // Live counts reflect the matching set only (3 matching: 2 open, 1 resolved)
    expect(within(filterGroup).getByRole('button', { name: /^All\b.*3$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Open\b.*2$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i })).toBeInTheDocument();

    // Sort order preserved: open high -> open low -> resolved
    expect(getQuestionIdsInOrder(qSection)).toEqual([
      'q-graph-open-high',
      'q-graph-open-low',
      'q-graph-res',
    ]);

    // Compose with Open and Resolved
    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*2$/i }));
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-graph-open-high', 'q-graph-open-low']);

    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i }));
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-graph-res']);

    // Live incoming update matching current query updates counts & list
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: makeQ('q-graph-res-2', {
          body: 'Graph shortest path summary',
          voteCount: 9,
          createdAt: '2026-12-20T10:04:00.000Z',
          acceptedAnswer: makeAcceptedAnswer('m-g-res-2', 'Use Dijkstra for non-negative edges.'),
        }),
      });
    });
    expect(within(filterGroup).getByRole('button', { name: /^All\b.*4$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*2$/i })).toBeInTheDocument();
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-graph-res-2', 'q-graph-res']);

    // Query with zero matches distinguishes no-match from "No questions yet."
    await user.clear(searchInput);
    await user.type(searchInput, 'nonexistent-term-xyz');
    expect(within(filterGroup).getByRole('button', { name: /^All\b.*0$/i })).toBeInTheDocument();
    expect(within(qSection).queryByText('No questions yet.')).toBeNull();
    expect(within(qSection).queryByText('No resolved questions yet.')).toBeNull();
    expect(within(qSection).getByText(/No matching/i)).toBeInTheDocument();

    // Whitespace-only query behaves like empty query and preserves existing empty states
    await user.clear(searchInput);
    await user.type(searchInput, '   ');
    expect(within(filterGroup).getByRole('button', { name: /^All\b.*5$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Open\b.*3$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*2$/i })).toBeInTheDocument();
  });

  it('preserves existing empty states when room has no questions or filter has no items with empty query', async () => {
    const user = userEvent.setup();
    await enterRoom(user, { questions: [] });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    expect(within(qSection).getByText('No questions yet.')).toBeInTheDocument();

    const qOnlyOpen = makeQ('q-1', { body: 'Single open question' });
    await act(async () => {
      fakeSocket.trigger('question:updated', { roomId: 'room-1', question: qOnlyOpen });
    });

    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });
    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*0$/i }));
    expect(within(qSection).getByText('No resolved questions yet.')).toBeInTheDocument();
  });

  it('preserves ask draft and per-question answer drafts while searching and clearing', async () => {
    const user = userEvent.setup();
    const qAlpha = makeQ('q-alpha', { body: 'Alpha dynamic programming question' });
    const qBeta = makeQ('q-beta', { body: 'Beta recursion question' });

    await enterRoom(user, { questions: [qAlpha, qBeta] });
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    // Type ask draft and switch to Anonymously
    await user.click(within(qSection).getByRole('radio', { name: /Anonymously/i }));
    await user.type(within(qSection).getByLabelText(/Ask a question/i), 'My ask draft stays');

    // Expand q-alpha and type answer draft
    const alphaCard = qSection.querySelector<HTMLElement>('[data-question-id="q-alpha"]')!;
    await user.click(within(alphaCard).getByRole('button', { name: /0 answers/i }));
    await user.type(within(alphaCard).getByLabelText(/Write an answer/i), 'Alpha answer draft');

    // Search for "beta" (hides q-alpha)
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);
    await user.type(searchInput, 'beta');
    expect(qSection.querySelector('[data-question-id="q-alpha"]')).toBeNull();
    expect(within(qSection).getByLabelText(/Ask a question/i)).toHaveValue('My ask draft stays');
    expect(within(qSection).getByRole('radio', { name: /Anonymously/i })).toBeChecked();

    // Clear search -> q-alpha returns with its unsent answer draft intact
    await user.click(within(qSection).getByRole('button', { name: /Clear search/i }));
    const alphaCardAgain = qSection.querySelector<HTMLElement>('[data-question-id="q-alpha"]')!;
    expect(within(alphaCardAgain).getByLabelText(/Write an answer/i)).toHaveValue(
      'Alpha answer draft',
    );
    expect(within(qSection).getByLabelText(/Ask a question/i)).toHaveValue('My ask draft stays');
  });

  it('reveals and focuses a target question hidden by both search and filter on a new chat focus request, once, then allows subsequent typing', async () => {
    const user = userEvent.setup();
    const qOpen = makeQ('q-open', { body: 'Cycle detection in directed graphs' });
    const qResolved = makeQ('q-resolved', {
      body: 'Why is BFS optimal for unweighted shortest paths?',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('msg-res-1', 'BFS explores by level.'),
    });
    const ans = {
      id: 'msg-res-1',
      questionId: 'q-resolved',
      body: 'BFS explores by level.',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
    };

    await enterRoom(user, {
      questions: [qOpen, qResolved],
      messages: [ans],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    // Hide q-resolved with both Open filter and non-matching search
    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i }));
    await user.type(searchInput, 'cycle');
    expect(qSection.querySelector('[data-question-id="q-resolved"]')).toBeNull();

    // Jump from Chat via "Answer to: ..."
    await user.click(screen.getByRole('tab', { name: /^Chat$/i }));
    await user.click(
      screen.getByRole('button', {
        name: /Answer to: Why is BFS optimal for unweighted shortest paths\?/i,
      }),
    );

    // Target is revealed (search cleared and filter reset) and focused once
    expect(searchInput).toHaveValue('');
    const resolvedCard = qSection.querySelector<HTMLElement>('[data-question-id="q-resolved"]')!;
    expect(resolvedCard).not.toBeNull();
    const answersBtn = within(resolvedCard).getByRole('button', {
      name: /1 answer/i,
      expanded: true,
    });
    await waitFor(() => {
      expect(answersBtn).toHaveFocus();
    });

    // Subsequent typing in search works and is not reset on live updates
    await user.type(searchInput, 'cycle');
    expect(searchInput).toHaveValue('cycle');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-open']);

    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: { ...qOpen, voteCount: 7 },
      });
    });
    expect(searchInput).toHaveValue('cycle');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-open']);
  });

  it('resets search on room or account changes and preserves anonymity, moderation, and viewer limits', async () => {
    const user = userEvent.setup();
    const qAnon = makeQ('q-anon', {
      body: 'Anonymous heap complexity question',
      isAnonymous: true,
      author: null,
    });
    const qNormal = makeQ('q-normal', {
      body: 'Normal tree balancing question',
    });

    const onQuestionAction = vi.fn();
    const baseProps = {
      selfName: 'Alex Rivera',
      currentUserId: 'user-1',
      isLurking: false,
      canControl: false,
      isLive: true,
      chatLocked: false,
      questions: [qAnon, qNormal],
      askedIds: [],
      votedIds: [],
      messages: [],
      outbox: [],
      expandedIds: [],
      askAnonymous: false,
      onAskAnonymousChange: () => {},
      onToggleExpand: () => {},
      onAskQuestion: async () => ({ ok: true as const }),
      onVoteQuestion: async () => {},
      onAcceptAnswer: async () => {},
      onSendAnswer: () => true,
      onRetryMessage: () => {},
      onDeleteMessage: () => {},
      myRole: 'moderator' as const,
      onQuestionAction,
    };

    const { rerender } = render(<QuestionsPanel {...baseProps} />);
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    await user.type(searchInput, 'heap');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-anon']);
    expect(within(qSection).getByText('Anonymous')).toBeInTheDocument();
    // Moderation menu remains available on searched anonymous question
    expect(
      within(qSection).getByRole('button', { name: /Actions for anonymous question/i }),
    ).toBeInTheDocument();

    // Account change resets search immediately
    rerender(<QuestionsPanel {...baseProps} currentUserId="user-2" selfName="Maya Chen" />);
    expect(searchInput).toHaveValue('');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-anon', 'q-normal']);

    // Viewer/lurker mode: can search and clear, still cannot ask or vote
    rerender(<QuestionsPanel {...baseProps} currentUserId="user-2" selfName="Maya Chen" isLurking />);
    expect(within(qSection).queryByLabelText(/Ask a question/i)).toBeNull();
    expect(within(qSection).queryByRole('button', { name: /Vote/i })).toBeNull();

    await user.type(searchInput, 'tree');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-normal']);
    await user.click(within(qSection).getByRole('button', { name: /Clear search/i }));
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-anon', 'q-normal']);
  });

  it('resets search when leaving a room and entering a room again', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-room-1', { body: 'Room one graph question' });

    await enterRoom(user, { questions: [q1] });
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);
    await user.type(searchInput, 'graph');
    expect(searchInput).toHaveValue('graph');

    // Leave room and rejoin
    await user.click(screen.getByRole('button', { name: /^Leave room$/i }));
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();

    await joinFromLobby(user);
    await act(async () => {
      fakeSocket.answerJoin({
        ...fixtureSnapshot,
        questions: [q1],
      });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSectionAgain = screen.getByRole('region', { name: 'Questions' });
    expect(within(qSectionAgain).getByLabelText(/Search loaded questions/i)).toHaveValue('');
  });
});
