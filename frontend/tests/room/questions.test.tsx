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

describe('Spec 027: Questions UI', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken('tok-q');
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
    if (lurk) {
      await user.click(screen.getByRole('checkbox', { name: /watch silently|lurk/i }));
    }
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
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

  it('tabs show open count, drafts survive switching, and ask form remembers choice until stay ends', async () => {
    const user = userEvent.setup();
    const qOpen = makeQ('q-1', { body: 'Open question' });
    const qDone = makeQ('q-2', {
      body: 'Answered question',
      acceptedAnswer: {
        messageId: 'm-1',
        body: 'Accepted text',
        createdAt: '2026-12-20T10:12:00.000Z',
        senderUserId: fixtureUser.id,
        senderName: fixtureUser.displayName,
        senderAvatarUrl: fixtureUser.avatarUrl,
      },
    });
    await enterRoom(user, { questions: [qOpen, qDone] });

    // Questions tab shows count of open (unaccepted) questions = 1
    const qTab = screen.getByRole('tab', { name: /Questions.*1/i });
    const chatTab = screen.getByRole('tab', { name: /^Chat$/i });

    // Type chat draft, switch to Questions, type question draft, switch back -> both drafts survive
    const chatInput = screen.getByPlaceholderText('Send a message...');
    await user.type(chatInput, 'Chat draft survives');

    await user.click(qTab);
    expect(screen.getByRole('button', { name: 'Ask as Alex Rivera' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Anonymously/i }));
    expect(screen.getByRole('button', { name: 'Ask anonymously' })).toBeInTheDocument();

    const askInput = screen.getByLabelText(/Ask a question/i);
    await user.type(askInput, 'My question draft');

    await user.click(chatTab);
    expect(screen.getByPlaceholderText('Send a message...')).toHaveValue('Chat draft survives');

    await user.click(qTab);
    expect(screen.getByLabelText(/Ask a question/i)).toHaveValue('My question draft');

    // Submit -> text stays until ack ok, then clears, and choice stays Anonymously
    await user.click(screen.getByRole('button', { name: 'Ask anonymously' }));
    const askEmit = fakeSocket.emitted.find((e) => e.event === 'question:ask');
    expect(askEmit?.args[0]).toEqual({
      roomId: 'room-1',
      body: 'My question draft',
      isAnonymous: true,
    });
    expect(screen.getByLabelText(/Ask a question/i)).toHaveValue('My question draft');

    await act(async () => {
      fakeSocket.answerLastAck('question:ask', { ok: true });
    });
    expect(screen.getByLabelText(/Ask a question/i)).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Ask anonymously' })).toBeInTheDocument();
  });

  it('votes send wanted value once on double click, own question has count without button, and focus stays on reorder', async () => {
    const user = userEvent.setup();
    const qOtherLow = makeQ('q-low', { body: 'Low vote Q', voteCount: 1, createdAt: '2026-12-20T10:11:00.000Z' });
    const qOtherHigh = makeQ('q-high', { body: 'High vote Q', voteCount: 2, createdAt: '2026-12-20T10:10:00.000Z' });
    const qMine = makeQ('q-mine', { body: 'Own question', voteCount: 3 });

    await enterRoom(user, {
      questions: [qOtherLow, qOtherHigh, qMine],
      myQuestions: { askedIds: ['q-mine'], votedIds: [] },
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));

    // Own question has no vote button
    expect(screen.queryByRole('button', { name: /Vote.*Own question/i })).toBeNull();

    // Vote on Low vote Q (double click -> 1 command)
    const voteLowBtn = screen.getByRole('button', { name: /Vote.*Low vote Q/i });
    expect(voteLowBtn).toHaveAttribute('aria-pressed', 'false');
    voteLowBtn.focus();
    await user.dblClick(voteLowBtn);

    const voteEmits = fakeSocket.emitted.filter((e) => e.event === 'question:vote');
    expect(voteEmits).toHaveLength(1);
    expect(voteEmits[0]?.args[0]).toEqual({ roomId: 'room-1', questionId: 'q-low', vote: true });

    // Server updates voteCount to 5 -> q-low moves above q-high, focus stays on voteLowBtn
    await act(async () => {
      fakeSocket.answerLastAck('question:vote', { ok: true });
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: { ...qOtherLow, voteCount: 5 },
      });
      fakeSocket.trigger('question:mine', {
        roomId: 'room-1',
        askedIds: ['q-mine'],
        votedIds: ['q-low'],
      });
    });

    const updatedBtn = screen.getByRole('button', { name: /Low vote Q/i });
    expect(updatedBtn).toHaveAttribute('aria-pressed', 'true');
    expect(updatedBtn).toHaveFocus();
  });

  it('shows partial answer notice, answers via outbox with questionId, chat cross-link, accept answer, and Deleted user', async () => {
    const user = userEvent.setup();
    const qDeletedAuthor = makeQ('q-del', {
      body: 'Question from deleted account',
      isAnonymous: false,
      author: null,
      answerCount: 5,
    });
    const ans1 = {
      id: 'msg-a1',
      questionId: 'q-del',
      body: 'Loaded answer 1',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };
    const ans2 = {
      id: 'msg-a2',
      questionId: 'q-del',
      body: 'Loaded answer 2',
      messageType: 'text',
      createdAt: '2026-12-20T10:16:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
    };

    await enterRoom(user, {
      controllerUserId: fixtureUser.id,
      questions: [qDeletedAuthor],
      messages: [ans1, ans2],
      myQuestions: { askedIds: [], votedIds: [] },
    });

    // Chat shows "Answer to: Question from deleted account" and clicking opens the question
    const answerLink = screen.getAllByRole('button', { name: /Answer to: Question from deleted account/i })[0];
    await user.click(answerLink);

    const qSection = screen.getByRole('region', { name: 'Questions' });
    expect(within(qSection).getByText('Deleted user')).toBeInTheDocument();
    expect(
      within(qSection).getByText('Showing 2 of 5 answers. Older ones are no longer loaded.'),
    ).toBeInTheDocument();

    // Send an answer -> emits chat:send with questionId and shows Sending...
    const answerInput = within(qSection).getByLabelText(/Write an answer/i);
    await user.type(answerInput, 'My new answer');
    await user.click(within(qSection).getByRole('button', { name: /Send answer/i }));

    const chatEmit = fakeSocket.emitted.find((e) => e.event === 'chat:send');
    expect(chatEmit?.args[0]).toMatchObject({
      roomId: 'room-1',
      body: 'My new answer',
      questionId: 'q-del',
    });
    expect(within(qSection).getByText('Sending...')).toBeInTheDocument();

    // Accept ans1 as controller
    const acceptBtns = within(qSection).getAllByRole('button', { name: /Accept answer/i });
    await user.click(acceptBtns[0]);
    const acceptEmit = fakeSocket.emitted.find((e) => e.event === 'question:accept');
    expect(acceptEmit?.args[0]).toEqual({
      roomId: 'room-1',
      questionId: 'q-del',
      messageId: 'msg-a1',
    });

    await act(async () => {
      fakeSocket.answerLastAck('question:accept', { ok: true });
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: {
          ...qDeletedAuthor,
          acceptedAnswer: {
            messageId: 'msg-a1',
            body: 'Loaded answer 1',
            createdAt: ans1.createdAt,
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: fixtureOtherUser.avatarUrl,
          },
        },
      });
    });

    expect(within(qSection).getByText('Accepted answer')).toBeInTheDocument();
    // Accepted answer is shown once (on top, not duplicated in list)
    expect(within(qSection).getAllByText('Loaded answer 1')).toHaveLength(1);
    // Still counts as shown: 2 of 5
    expect(
      within(qSection).getByText('Showing 2 of 5 answers. Older ones are no longer loaded.'),
    ).toBeInTheDocument();
  });

  it('shows self-answer warning on own anonymous question, replaces answer box when chat locked, and handles refusals', async () => {
    const user = userEvent.setup();
    const qMyAnon = makeQ('q-my-anon', {
      body: 'My anon question',
      isAnonymous: true,
      author: null,
    });
    const qOther = makeQ('q-other', { body: 'Other question' });

    await enterRoom(user, {
      questions: [qMyAnon, qOther],
      myQuestions: { askedIds: ['q-my-anon'], votedIds: [] },
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    // Expand own anonymous question -> shows "This answer shows your name."
    const myAnonCard = qSection.querySelector<HTMLElement>('[data-question-id="q-my-anon"]')!;
    await user.click(within(myAnonCard).getByRole('button', { name: /0 answers/i, expanded: false }));
    expect(within(myAnonCard).getByText('This answer shows your name.')).toBeInTheDocument();

    // Ask refusal: RATE_LIMITED shows clear text in role="alert" (no duplicate toast)
    await user.type(within(qSection).getByLabelText(/Ask a question/i), 'Too fast');
    await user.click(within(qSection).getByRole('button', { name: /Ask as Alex Rivera/i }));
    await act(async () => {
      fakeSocket.answerLastAck('question:ask', {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Rate limit exceeded.',
      });
    });
    expect(within(qSection).getByRole('alert')).toHaveTextContent(
      'You are asking a lot at once. Wait a minute and try again.',
    );

    // Vote refusal: QUESTION_NOT_FOUND shows toast
    await user.click(within(qSection).getByRole('button', { name: /Vote.*Other question/i }));
    await act(async () => {
      fakeSocket.answerLastAck('question:vote', {
        ok: false,
        code: 'QUESTION_NOT_FOUND',
        message: 'Question not found.',
      });
    });
    expect(await screen.findByText(/no longer available/i)).toBeInTheDocument();

    // Chat locked in PROBLEM phase replaces answer input with reason
    await act(async () => {
      fakeSocket.trigger('room:phase:changed', { roomId: 'room-1', phase: 'PROBLEM' });
    });
    expect(within(qSection).queryByLabelText(/Write an answer/i)).toBeNull();
    expect(within(qSection).getByText(/Chat unlocked in DISCUSSION phase/i)).toBeInTheDocument();
  });

  it('viewer can read questions and answers but has no ask form, vote button, answer input, or accept button', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-v1', { body: 'Viewer readable question', answerCount: 1 });
    const ans = {
      id: 'msg-v1',
      questionId: 'q-v1',
      body: 'Viewer readable answer',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };
    await enterRoom(user, { questions: [q1], messages: [ans] }, true);

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    expect(within(qSection).getByText('Viewer readable question')).toBeInTheDocument();
    expect(within(qSection).queryByLabelText(/Ask a question/i)).toBeNull();
    expect(within(qSection).queryByRole('button', { name: /Vote/i })).toBeNull();

    await user.click(within(qSection).getByRole('button', { name: /1 answer/i }));
    expect(within(qSection).getByText('Viewer readable answer')).toBeInTheDocument();
    expect(within(qSection).queryByLabelText(/Write an answer/i)).toBeNull();
    expect(within(qSection).queryByRole('button', { name: /Accept answer/i })).toBeNull();
  });

  it('keeps focus in AskForm when a question arrives or a slow vote ack returns', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-focus-1', { body: 'First peer question', voteCount: 1 });
    await enterRoom(user, { questions: [q1] });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });

    const voteBtn = within(qSection).getByRole('button', { name: /First peer question/i });
    await user.click(voteBtn);
    expect(fakeSocket.emitted.filter((e) => e.event === 'question:vote')).toHaveLength(1);

    // Move focus to AskForm while vote ack is still in flight
    const askInput = within(qSection).getByLabelText(/Ask a question/i);
    await user.click(askInput);
    await user.type(askInput, 'Draft text');
    expect(askInput).toHaveFocus();

    // Another question arrives -> focus must stay in AskForm
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: makeQ('q-focus-2', { body: 'Arriving question', voteCount: 0 }),
      });
    });
    expect(askInput).toHaveFocus();

    // Slow vote ack returns -> focus must stay in AskForm and Space types into textarea
    await act(async () => {
      fakeSocket.answerLastAck('question:vote', { ok: true });
      fakeSocket.trigger('question:mine', {
        roomId: 'room-1',
        askedIds: [],
        votedIds: ['q-focus-1'],
      });
    });
    expect(askInput).toHaveFocus();
    await user.keyboard(' more');
    expect(askInput).toHaveValue('Draft text more');
    expect(fakeSocket.emitted.filter((e) => e.event === 'question:vote')).toHaveLength(1);
  });

  it('preserves answer draft when collapsing and re-expanding a question', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-draft-1', { body: 'Draft preservation question' });
    await enterRoom(user, { questions: [q1] });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const card = qSection.querySelector<HTMLElement>('[data-question-id="q-draft-1"]')!;

    const toggleBtn = within(card).getByRole('button', { name: /0 answers/i });
    await user.click(toggleBtn);
    const answerInput = within(card).getByLabelText(/Write an answer/i);
    await user.type(answerInput, 'Work in progress answer');

    // Collapse then re-expand -> draft survives
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(within(card).getByLabelText(/Write an answer/i)).toHaveValue('Work in progress answer');
  });

  it('offline ask shows only the toast and no form alert', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const askInput = within(qSection).getByLabelText(/Ask a question/i);
    await user.type(askInput, 'Offline question');

    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    await user.click(within(qSection).getByRole('button', { name: /Ask as Alex Rivera/i }));
    expect(await screen.findByText(/You are offline/i)).toBeInTheDocument();
    expect(within(qSection).queryByRole('alert')).toBeNull();
    expect(askInput).toHaveValue('Offline question');
  });

  it('announces a failed answer in an already-mounted aria-live polite region on the Questions tab', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-live-1', { body: 'Live region question' });
    await enterRoom(user, { questions: [q1] });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const card = qSection.querySelector<HTMLElement>('[data-question-id="q-live-1"]')!;

    await user.click(within(card).getByRole('button', { name: /0 answers/i }));
    await user.type(within(card).getByLabelText(/Write an answer/i), 'Answer that will fail');
    await user.click(within(card).getByRole('button', { name: /Send answer/i }));

    // Already mounted while sending, empty before failure
    const liveRegion = card.querySelector<HTMLElement>('[aria-live="polite"]');
    expect(liveRegion).not.toBeNull();
    expect(liveRegion?.textContent?.trim()).toBe('');

    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Chat is locked.',
      });
    });

    expect(liveRegion?.textContent).toContain('Not sent');
    expect(liveRegion?.textContent).toContain('Chat is locked.');
    expect(liveRegion?.textContent).not.toContain('Retry');
    expect(liveRegion?.textContent).not.toContain('Delete');
  });

  it('clicking "Answer to: ..." brings the question into view and focuses its answers button', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-jump-1', { body: 'Jump target question', answerCount: 1 });
    const ans = {
      id: 'msg-jump-1',
      questionId: 'q-jump-1',
      body: 'Jump target answer',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };
    await enterRoom(user, { questions: [q1], messages: [ans] });

    const origScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoViewMock = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;
    try {
      const answerLink = screen.getByRole('button', { name: /Answer to: Jump target question/i });
      await user.click(answerLink);

      const qSection = screen.getByRole('region', { name: 'Questions' });
      const card = qSection.querySelector<HTMLElement>('[data-question-id="q-jump-1"]')!;
      const answersBtn = within(card).getByRole('button', { name: /1 answer/i, expanded: true });

      expect(scrollIntoViewMock).toHaveBeenCalled();
      expect(answersBtn).toHaveFocus();
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('QuestionsPanel double-vote guard sends one vote while busy and uses aria-busy instead of disabled', async () => {
    const user = userEvent.setup();
    let resolveVote!: () => void;
    const onVoteQuestion = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveVote = resolve;
        }),
    );
    const q1 = makeQ('q-guard-1', { body: 'Double vote guard question', voteCount: 0 });

    render(
      <QuestionsPanel
        selfName="Alex Rivera"
        isLurking={false}
        canControl={false}
        isLive={true}
        chatLocked={false}
        questions={[q1]}
        askedIds={[]}
        votedIds={[]}
        messages={[]}
        outbox={[]}
        expandedIds={[]}
        askAnonymous={false}
        onAskAnonymousChange={() => {}}
        onToggleExpand={() => {}}
        onAskQuestion={async () => ({ ok: true })}
        onVoteQuestion={onVoteQuestion}
        onAcceptAnswer={async () => {}}
        onSendAnswer={() => true}
        onRetryMessage={() => {}}
        onDeleteMessage={() => {}}
      />,
    );

    const voteBtn = screen.getByRole('button', { name: /Double vote guard question/i });
    await user.click(voteBtn);
    await user.click(voteBtn);

    expect(onVoteQuestion).toHaveBeenCalledTimes(1);
    expect(voteBtn).toHaveAttribute('aria-busy', 'true');
    expect(voteBtn).toBeEnabled();

    await act(async () => {
      resolveVote();
    });
    expect(voteBtn).toHaveAttribute('aria-busy', 'false');
  });
});
