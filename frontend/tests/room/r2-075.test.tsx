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

describe('Spec 075: Private session question bookmarks', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    localStorage.clear();
    sessionStorage.clear();
    setAccessToken('tok-075');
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

  it('toggles private bookmarks with distinct accessible name and pressed state, explains session lifetime, provides bookmarked-only filter with count, empty state and way back, and stays distinct from voting and accepting', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-1', {
      body: 'How does Dijkstra handle negative weights?',
      voteCount: 3,
      answerCount: 1,
      createdAt: '2026-12-20T10:01:00.000Z',
    });
    const q2 = makeQ('q-2', {
      body: 'When should we use Bellman-Ford?',
      voteCount: 1,
      answerCount: 0,
      createdAt: '2026-12-20T10:02:00.000Z',
    });
    const ans1 = {
      id: 'msg-a1',
      questionId: 'q-1',
      body: 'Dijkstra assumes non-negative edge weights.',
      messageType: 'text',
      createdAt: '2026-12-20T10:05:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };

    await enterRoom(user, {
      controllerUserId: fixtureUser.id,
      questions: [q1, q2],
      messages: [ans1],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    // Explains session lifetime
    expect(within(qSection).getByText(/room session/i)).toBeInTheDocument();

    // Bookmarked-only toggle starts at 0 and unpressed
    const bookmarkedToggle = within(qSection).getByRole('button', {
      name: /^Bookmarked\b.*0$/i,
    });
    expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'false');

    // Empty state when toggled with 0 bookmarks offers a clear way back
    await user.click(bookmarkedToggle);
    expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'true');
    expect(within(qSection).getByText(/No bookmarked questions/i)).toBeInTheDocument();
    const showAllBtn = within(qSection).getByRole('button', { name: /Show all questions/i });
    await user.click(showAllBtn);
    expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'false');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-1', 'q-2']);

    const callsBefore = stub.calls.length;
    const emitsBefore = fakeSocket.emitted.length;

    // Distinct accessible name, pressed state, and accessible description on question bookmark button
    const card1 = qSection.querySelector<HTMLElement>('[data-question-id="q-1"]')!;
    const bookmarkBtn1 = within(card1).getByRole('button', {
      name: /^Bookmark question$/i,
    });
    expect(bookmarkBtn1).toHaveAttribute('aria-pressed', 'false');
    expect(bookmarkBtn1).toHaveAccessibleDescription(
      'How does Dijkstra handle negative weights?',
    );

    await user.click(bookmarkBtn1);
    const unmarkBtn1 = within(card1).getByRole('button', {
      name: /^Remove bookmark for question$/i,
    });
    expect(unmarkBtn1).toHaveAttribute('aria-pressed', 'true');
    expect(unmarkBtn1).toHaveAccessibleDescription(
      'How does Dijkstra handle negative weights?',
    );

    // Vote button and Accept answer remain distinct and untouched
    const voteBtn1 = within(card1).getByRole('button', {
      name: /Vote for How does Dijkstra handle negative weights\?/i,
    });
    expect(voteBtn1).toHaveAttribute('aria-pressed', 'false');
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i })).toBeInTheDocument();

    // Zero network writes, zero socket emits, zero storage persistence
    expect(stub.calls.length).toBe(callsBefore);
    expect(fakeSocket.emitted.length).toBe(emitsBefore);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('combines bookmarked-only with search and All/Open/Resolved while preserving sort, live status changes, ask drafts and answer drafts', async () => {
    const user = userEvent.setup();
    const qOpenHigh = makeQ('q-open-high', {
      body: 'Graph cycle detection with DFS',
      voteCount: 5,
      createdAt: '2026-12-20T10:02:00.000Z',
    });
    const qOpenLow = makeQ('q-open-low', {
      body: 'Graph coloring heuristics',
      voteCount: 2,
      createdAt: '2026-12-20T10:01:00.000Z',
    });
    const qResolved = makeQ('q-resolved', {
      body: 'Graph shortest path in unweighted trees',
      voteCount: 8,
      createdAt: '2026-12-20T10:03:00.000Z',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('m-res-1', 'Use BFS with a FIFO queue.'),
    });

    await enterRoom(user, {
      questions: [qOpenLow, qResolved, qOpenHigh],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    // Save ask draft and answer draft on q-open-low
    await user.type(within(qSection).getByLabelText(/Ask a question/i), 'Ask draft stays');
    const openLowCard = qSection.querySelector<HTMLElement>('[data-question-id="q-open-low"]')!;
    await user.click(within(openLowCard).getByRole('button', { name: /0 answers/i }));
    await user.type(within(openLowCard).getByLabelText(/Write an answer/i), 'Answer draft stays');

    // Bookmark q-open-high and q-resolved (leave q-open-low unmarked)
    await user.click(
      within(qSection.querySelector<HTMLElement>('[data-question-id="q-open-high"]')!).getByRole(
        'button',
        { name: /^Bookmark question$/i },
      ),
    );
    await user.click(
      within(qSection.querySelector<HTMLElement>('[data-question-id="q-resolved"]')!).getByRole(
        'button',
        { name: /^Bookmark question$/i },
      ),
    );

    // Turn on Bookmarked filter -> sort order preserved (open before resolved)
    await user.click(within(qSection).getByRole('button', { name: /^Bookmarked\b.*2$/i }));
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-open-high', 'q-resolved']);
    expect(within(filterGroup).getByRole('button', { name: /^All\b.*2$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i })).toBeInTheDocument();

    // Compose with Open filter and search
    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i }));
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-open-high']);

    await user.type(searchInput, 'cycle');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-open-high']);

    // Live status change: q-open-high becomes resolved -> moves out of Open view
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: {
          ...qOpenHigh,
          answerCount: 1,
          acceptedAnswer: makeAcceptedAnswer('m-high-acc', 'Track recursion stack.'),
        },
      });
    });
    expect(getQuestionIdsInOrder(qSection)).toEqual([]);
    expect(within(filterGroup).getByRole('button', { name: /^Open\b.*0$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i })).toBeInTheDocument();

    // Return to all questions -> ask draft and q-open-low answer draft are intact
    await user.click(within(qSection).getByRole('button', { name: /Show all questions/i }));
    expect(within(qSection).getByLabelText(/Ask a question/i)).toHaveValue('Ask draft stays');
    const openLowAgain = qSection.querySelector<HTMLElement>('[data-question-id="q-open-low"]')!;
    expect(within(openLowAgain).getByLabelText(/Write an answer/i)).toHaveValue(
      'Answer draft stays',
    );
  });

  it('moves focus to a sensible control when unmarking the final visible bookmarked item', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-final', { body: 'Single bookmarked question' });
    const q2 = makeQ('q-other', { body: 'Unmarked question' });

    await enterRoom(user, { questions: [q1, q2] });
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    const card1 = qSection.querySelector<HTMLElement>('[data-question-id="q-final"]')!;
    await user.click(within(card1).getByRole('button', { name: /^Bookmark question$/i }));
    await user.click(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i }));
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-final']);

    // Unmark the final visible item
    const unmarkBtn = within(
      qSection.querySelector<HTMLElement>('[data-question-id="q-final"]')!,
    ).getByRole('button', { name: /^Remove bookmark for question$/i });
    await user.click(unmarkBtn);

    expect(getQuestionIdsInOrder(qSection)).toEqual([]);
    const showAllBtn = within(qSection).getByRole('button', { name: /Show all questions/i });
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(showAllBtn).toHaveFocus();
    });
  });

  it('reveals an unmarked target on a chat focus request and focuses once without overriding later bookmark toggles', async () => {
    const user = userEvent.setup();
    const qBookmarked = makeQ('q-bookmarked', { body: 'Bookmarked DFS question' });
    const qUnmarked = makeQ('q-unmarked', {
      body: 'Unmarked target question from chat',
      answerCount: 1,
    });
    const ans = {
      id: 'msg-unmarked-1',
      questionId: 'q-unmarked',
      body: 'Here is the answer in chat.',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
    };

    await enterRoom(user, {
      questions: [qBookmarked, qUnmarked],
      messages: [ans],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    // Bookmark only q-bookmarked and enable Bookmarked filter
    await user.click(
      within(qSection.querySelector<HTMLElement>('[data-question-id="q-bookmarked"]')!).getByRole(
        'button',
        { name: /^Bookmark question$/i },
      ),
    );
    await user.click(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i }));
    expect(qSection.querySelector('[data-question-id="q-unmarked"]')).toBeNull();

    // Switch to Chat tab (bookmark state persists while mounted) and click "Answer to: ..."
    await user.click(screen.getByRole('tab', { name: /^Chat$/i }));
    await user.click(
      screen.getByRole('button', {
        name: /Answer to: Unmarked target question from chat/i,
      }),
    );

    // Unmarked target is revealed, Bookmarked filter is cleared, and target answers button is focused once
    const bookmarkedToggle = within(qSection).getByRole('button', {
      name: /^Bookmarked\b.*1$/i,
    });
    expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'false');
    const unmarkedCard = qSection.querySelector<HTMLElement>('[data-question-id="q-unmarked"]')!;
    expect(unmarkedCard).not.toBeNull();
    const answersBtn = within(unmarkedCard).getByRole('button', {
      name: /1 answer/i,
      expanded: true,
    });
    await waitFor(() => {
      expect(answersBtn).toHaveFocus();
    });

    // Re-enabling Bookmarked filter works and stays active across subsequent live updates
    await user.click(bookmarkedToggle);
    expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'true');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-bookmarked']);

    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: { ...qUnmarked, voteCount: 4 },
      });
    });
    expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'true');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-bookmarked']);
  });

  it('preserves bookmarks across normal tab changes while mounted and prunes deleted questions', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-keep', { body: 'Keep this bookmarked question' });
    const q2 = makeQ('q-delete', { body: 'Delete this bookmarked question' });

    await enterRoom(user, { questions: [q1, q2] });
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    await user.click(
      within(qSection.querySelector<HTMLElement>('[data-question-id="q-keep"]')!).getByRole(
        'button',
        { name: /^Bookmark question$/i },
      ),
    );
    await user.click(
      within(qSection.querySelector<HTMLElement>('[data-question-id="q-delete"]')!).getByRole(
        'button',
        { name: /^Bookmark question$/i },
      ),
    );
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*2$/i })).toBeInTheDocument();

    // Switch to Chat and back to Questions -> bookmarks preserved
    await user.click(screen.getByRole('tab', { name: /^Chat$/i }));
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*2$/i })).toBeInTheDocument();

    // Delete q-delete -> pruned from bookmark count immediately
    await act(async () => {
      fakeSocket.trigger('question:deleted', { roomId: 'room-1', questionId: 'q-delete' });
    });
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i })).toBeInTheDocument();

    // Re-adding a question with the same ID does not resurrect the pruned bookmark
    await act(async () => {
      fakeSocket.trigger('question:updated', { roomId: 'room-1', question: q2 });
    });
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i })).toBeInTheDocument();
  });

  it('resets bookmarks on room or account change even with reused IDs, and verifies anonymous and read-only viewer behaviour', async () => {
    const user = userEvent.setup();
    const qAnon = makeQ('q-shared-id', {
      body: 'Anonymous dynamic programming question',
      isAnonymous: true,
      author: null,
    });
    const qNormal = makeQ('q-other-id', {
      body: 'Normal tree balancing question',
    });

    const baseProps = {
      roomId: 'room-a',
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
    };

    const { rerender } = render(<QuestionsPanel {...baseProps} />);
    const qSection = screen.getByRole('region', { name: 'Questions' });

    // Bookmark anonymous question -> author stays hidden
    const anonCard = qSection.querySelector<HTMLElement>('[data-question-id="q-shared-id"]')!;
    await user.click(within(anonCard).getByRole('button', { name: /^Bookmark question$/i }));
    expect(within(anonCard).getByText('Anonymous')).toBeInTheDocument();
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i })).toBeInTheDocument();

    // Room change with identical reused question IDs resets bookmarks and filter
    await user.click(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i }));
    rerender(<QuestionsPanel {...baseProps} roomId="room-b" />);
    const resetToggleRoom = within(qSection).getByRole('button', { name: /^Bookmarked\b.*0$/i });
    expect(resetToggleRoom).toHaveAttribute('aria-pressed', 'false');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-shared-id', 'q-other-id']);

    // Bookmark again, then switch account with identical reused IDs -> resets bookmarks
    await user.click(
      within(qSection.querySelector<HTMLElement>('[data-question-id="q-shared-id"]')!).getByRole(
        'button',
        { name: /^Bookmark question$/i },
      ),
    );
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i })).toBeInTheDocument();

    rerender(<QuestionsPanel {...baseProps} roomId="room-b" currentUserId="user-2" selfName="Maya Chen" />);
    expect(within(qSection).getByRole('button', { name: /^Bookmarked\b.*0$/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Read-only viewer (lurker): can bookmark and filter locally, still cannot ask or vote
    rerender(
      <QuestionsPanel
        {...baseProps}
        roomId="room-b"
        currentUserId="user-2"
        selfName="Maya Chen"
        isLurking
      />,
    );
    expect(within(qSection).queryByLabelText(/Ask a question/i)).toBeNull();
    expect(within(qSection).queryByRole('button', { name: /Vote for/i })).toBeNull();

    await user.click(
      within(qSection.querySelector<HTMLElement>('[data-question-id="q-other-id"]')!).getByRole(
        'button',
        { name: /^Bookmark question$/i },
      ),
    );
    await user.click(within(qSection).getByRole('button', { name: /^Bookmarked\b.*1$/i }));
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-other-id']);
  });
});
