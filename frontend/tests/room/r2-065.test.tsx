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
): NonNullable<Question['acceptedAnswer']> {
  return {
    messageId,
    body,
    createdAt: '2026-12-20T10:12:00.000Z',
    senderUserId: fixtureUser.id,
    senderName: fixtureUser.displayName,
    senderAvatarUrl: fixtureUser.avatarUrl,
  };
}

describe('Spec 065: Help filters inside QuestionsPanel', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken('tok-065');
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

  it('provides accessible All, Open, and Resolved filters with live counts, defaults to All, and keeps existing ordering within each set', async () => {
    const user = userEvent.setup();
    const qOpenLow = makeQ('q-open-low', {
      body: 'Open low votes',
      voteCount: 1,
      createdAt: '2026-12-20T10:02:00.000Z',
    });
    const qOpenHigh = makeQ('q-open-high', {
      body: 'Open high votes',
      voteCount: 5,
      createdAt: '2026-12-20T10:03:00.000Z',
    });
    const qResolvedLow = makeQ('q-res-low', {
      body: 'Resolved low votes',
      voteCount: 2,
      createdAt: '2026-12-20T10:01:00.000Z',
      acceptedAnswer: makeAcceptedAnswer('m-res-low'),
    });
    const qResolvedHigh = makeQ('q-res-high', {
      body: 'Resolved high votes',
      voteCount: 8,
      createdAt: '2026-12-20T10:04:00.000Z',
      acceptedAnswer: makeAcceptedAnswer('m-res-high'),
    });

    await enterRoom(user, {
      questions: [qOpenLow, qResolvedLow, qOpenHigh, qResolvedHigh],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });

    const allBtn = within(filterGroup).getByRole('button', { name: /^All\b.*4$/i });
    const openBtn = within(filterGroup).getByRole('button', { name: /^Open\b.*2$/i });
    const resolvedBtn = within(filterGroup).getByRole('button', { name: /^Resolved\b.*2$/i });

    // Default All: open first (high -> low), then resolved (high -> low)
    expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    expect(openBtn).toHaveAttribute('aria-pressed', 'false');
    expect(resolvedBtn).toHaveAttribute('aria-pressed', 'false');
    expect(getQuestionIdsInOrder(qSection)).toEqual([
      'q-open-high',
      'q-open-low',
      'q-res-high',
      'q-res-low',
    ]);

    // Switch to Open via keyboard
    openBtn.focus();
    await user.keyboard('{Enter}');
    expect(allBtn).toHaveAttribute('aria-pressed', 'false');
    expect(openBtn).toHaveAttribute('aria-pressed', 'true');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-open-high', 'q-open-low']);

    // Switch to Resolved via keyboard Space
    resolvedBtn.focus();
    await user.keyboard(' ');
    expect(resolvedBtn).toHaveAttribute('aria-pressed', 'true');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-res-high', 'q-res-low']);
  });

  it('distinguishes no questions yet from no matching questions in Open or Resolved', async () => {
    const user = userEvent.setup();
    await enterRoom(user, { questions: [] });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });

    expect(within(filterGroup).getByRole('button', { name: /^All\b.*0$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Open\b.*0$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*0$/i })).toBeInTheDocument();
    expect(within(qSection).getByText('No questions yet.')).toBeInTheDocument();

    // Add one open question -> Resolved has no matches (distinct from "No questions yet.")
    const qOpen = makeQ('q-only-open', { body: 'Only open question' });
    await act(async () => {
      fakeSocket.trigger('question:updated', { roomId: 'room-1', question: qOpen });
    });

    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*0$/i }));
    expect(within(qSection).queryByText('No questions yet.')).toBeNull();
    expect(within(qSection).getByText(/No resolved questions/i)).toBeInTheDocument();

    // Resolve it -> Open now has no matches (distinct from "No questions yet.")
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: { ...qOpen, acceptedAnswer: makeAcceptedAnswer('m-1') },
      });
    });

    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*0$/i }));
    expect(within(qSection).queryByText('No questions yet.')).toBeNull();
    expect(within(qSection).getByText(/No open questions/i)).toBeInTheDocument();
  });

  it('refreshes counts and filtered results on incoming updates and resolution without server calls', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-1', { body: 'First open question', answerCount: 1 });
    const ans1 = {
      id: 'msg-a1',
      questionId: 'q-1',
      body: 'Answer to resolve',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };
    await enterRoom(user, {
      controllerUserId: fixtureUser.id,
      questions: [q1],
      messages: [ans1],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });

    const callsBeforeFilter = stub.calls.length;
    const emitsBeforeFilter = fakeSocket.emitted.length;

    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i }));
    expect(within(qSection).getByText('First open question')).toBeInTheDocument();
    // Filtering makes zero HTTP or socket calls
    expect(stub.calls.length).toBe(callsBeforeFilter);
    expect(fakeSocket.emitted.length).toBe(emitsBeforeFilter);

    // Incoming new open question appears and updates counts
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: makeQ('q-2', { body: 'Incoming open question' }),
      });
    });
    expect(within(filterGroup).getByRole('button', { name: /^All\b.*2$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Open\b.*2$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*0$/i })).toBeInTheDocument();
    expect(within(qSection).getByText('Incoming open question')).toBeInTheDocument();

    // Resolving q-1 removes it from Open and moves count to Resolved
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: { ...q1, acceptedAnswer: makeAcceptedAnswer('msg-a1', 'Answer to resolve') },
      });
    });
    expect(within(filterGroup).getByRole('button', { name: /^All\b.*2$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i })).toBeInTheDocument();
    expect(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i })).toBeInTheDocument();
    expect(within(qSection).queryByText('First open question')).toBeNull();
    expect(within(qSection).getByText('Incoming open question')).toBeInTheDocument();

    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i }));
    expect(within(qSection).getByText('First open question')).toBeInTheDocument();
    expect(within(qSection).queryByText('Incoming open question')).toBeNull();
  });

  it('reveals and focuses a hidden question on focus request without repeatedly resetting user selection', async () => {
    const user = userEvent.setup();
    const qOpen = makeQ('q-open', { body: 'Still open question' });
    const qResolved = makeQ('q-resolved', {
      body: 'Resolved target question',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('msg-res-1', 'Resolved answer body'),
    });
    const ans = {
      id: 'msg-res-1',
      questionId: 'q-resolved',
      body: 'Resolved answer body',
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

    // Switch to Questions and pick Open filter (hiding q-resolved)
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });
    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i }));
    expect(within(qSection).queryByText('Resolved target question')).toBeNull();

    // Switch to Chat and click "Answer to: Resolved target question"
    await user.click(screen.getByRole('tab', { name: /^Chat$/i }));
    const answerLink = screen.getByRole('button', {
      name: /Answer to: Resolved target question/i,
    });
    await user.click(answerLink);

    // Filter switched to reveal q-resolved and focus its answers button
    const resolvedCard = qSection.querySelector<HTMLElement>('[data-question-id="q-resolved"]');
    expect(resolvedCard).not.toBeNull();
    const answersBtn = within(resolvedCard!).getByRole('button', {
      name: /1 answer/i,
      expanded: true,
    });
    await waitFor(() => {
      expect(answersBtn).toHaveFocus();
    });

    // User chooses Open again -> selection must stick (not reset back to All)
    const openBtn = within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i });
    await user.click(openBtn);
    expect(openBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(qSection).queryByText('Resolved target question')).toBeNull();

    // Even after an incoming update, user's Open selection stays intact
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: { ...qOpen, voteCount: 4 },
      });
    });
    expect(openBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(qSection).queryByText('Resolved target question')).toBeNull();
  });

  it('preserves ask draft, anonymity, votes, answer history, and lurker limits across filter switches', async () => {
    const user = userEvent.setup();
    const qOpen = makeQ('q-open', { body: 'Open peer question', voteCount: 1, answerCount: 1 });
    const qResolved = makeQ('q-res', {
      body: 'Resolved peer question',
      voteCount: 2,
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('msg-r1', 'Accepted body'),
    });
    const ansOpen = {
      id: 'msg-o1',
      questionId: 'q-open',
      body: 'Open answer history',
      messageType: 'text',
      createdAt: '2026-12-20T10:14:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
    };
    const ansRes = {
      id: 'msg-r1',
      questionId: 'q-res',
      body: 'Accepted body',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
    };

    await enterRoom(user, {
      questions: [qOpen, qResolved],
      messages: [ansOpen, ansRes],
      myQuestions: { askedIds: [], votedIds: ['q-open'] },
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });

    // Type ask draft and switch to Anonymously
    await user.click(within(qSection).getByRole('radio', { name: /Anonymously/i }));
    await user.type(within(qSection).getByLabelText(/Ask a question/i), 'Draft kept across filters');

    // Expand q-open to check answer history and vote state
    const openCard = qSection.querySelector<HTMLElement>('[data-question-id="q-open"]')!;
    await user.click(within(openCard).getByRole('button', { name: /1 answer/i }));
    expect(within(openCard).getByText('Open answer history')).toBeInTheDocument();
    expect(
      within(openCard).getByRole('button', { name: /Remove vote for Open peer question/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Switch Resolved -> Open -> All: draft, anonymity, vote, and expanded answer history survive
    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i }));
    expect(within(qSection).getByLabelText(/Ask a question/i)).toHaveValue(
      'Draft kept across filters',
    );
    expect(within(qSection).getByRole('radio', { name: /Anonymously/i })).toBeChecked();

    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i }));
    expect(within(qSection).getByLabelText(/Ask a question/i)).toHaveValue(
      'Draft kept across filters',
    );
    const openCardAgain = qSection.querySelector<HTMLElement>('[data-question-id="q-open"]')!;
    expect(within(openCardAgain).getByText('Open answer history')).toBeInTheDocument();
    expect(
      within(openCardAgain).getByRole('button', { name: /Remove vote for Open peer question/i }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('allows lurkers to filter questions while preserving lurker read-only limits', async () => {
    const user = userEvent.setup();
    const qOpen = makeQ('q-lurk-open', { body: 'Lurker open question' });
    const qRes = makeQ('q-lurk-res', {
      body: 'Lurker resolved question',
      acceptedAnswer: makeAcceptedAnswer('msg-lr1', 'Lurker accepted answer'),
    });

    await enterRoom(user, { questions: [qOpen, qRes] }, true);

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });

    expect(within(qSection).queryByLabelText(/Ask a question/i)).toBeNull();
    expect(within(qSection).queryByRole('button', { name: /Vote/i })).toBeNull();

    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i }));
    expect(within(qSection).getByText('Lurker resolved question')).toBeInTheDocument();
    expect(within(qSection).queryByText('Lurker open question')).toBeNull();
    expect(within(qSection).queryByLabelText(/Ask a question/i)).toBeNull();
    expect(within(qSection).queryByRole('button', { name: /Vote/i })).toBeNull();
  });
});
