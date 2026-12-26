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

describe('Spec 065 regression: answer drafts across filters, empty states, and live resolution', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    localStorage.clear();
    sessionStorage.clear();
    setAccessToken('tok-065-drafts');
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
  ) {
    render(
      <>
        <StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />
        <Toaster />
      </>,
    );
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user);
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({
        ...fixtureSnapshot,
        ...snapshotOverrides,
      });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  it('preserves unsent answer draft when switching Resolved -> Open -> Resolved/All without persistent storage', async () => {
    const user = userEvent.setup();
    const qOpen = makeQ('q-open', { body: 'Open question' });
    const qResolved = makeQ('q-res', {
      body: 'Resolved question',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('msg-r1', 'Accepted body'),
    });

    await enterRoom(user, { questions: [qOpen, qResolved] });
    await user.click(screen.getByRole('tab', { name: /Questions/i }));

    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });

    // Switch to Resolved, expand q-res, type unsent answer draft
    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i }));
    const resCard = qSection.querySelector<HTMLElement>('[data-question-id="q-res"]')!;
    await user.click(within(resCard).getByRole('button', { name: /1 answer/i }));
    await user.type(within(resCard).getByLabelText(/Write an answer/i), 'Follow-up note for resolved');

    // Switch Resolved -> Open (unmounts q-res), then back to Resolved -> draft survives
    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i }));
    expect(qSection.querySelector('[data-question-id="q-res"]')).toBeNull();

    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i }));
    const resCardAgain = qSection.querySelector<HTMLElement>('[data-question-id="q-res"]')!;
    expect(within(resCardAgain).getByLabelText(/Write an answer/i)).toHaveValue(
      'Follow-up note for resolved',
    );

    // Also survives switching to All and uses no localStorage/sessionStorage
    await user.click(within(filterGroup).getByRole('button', { name: /^All\b.*2$/i }));
    const resCardInAll = qSection.querySelector<HTMLElement>('[data-question-id="q-res"]')!;
    expect(within(resCardInAll).getByLabelText(/Write an answer/i)).toHaveValue(
      'Follow-up note for resolved',
    );
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('preserves unsent answer draft across live resolution and empty Open filter results', async () => {
    const user = userEvent.setup();
    const qOnlyOpen = makeQ('q-live-res', { body: 'Soon resolved question' });

    await enterRoom(user, { questions: [qOnlyOpen] });
    await user.click(screen.getByRole('tab', { name: /Questions/i }));

    const qSection = screen.getByRole('region', { name: 'Questions' });
    const filterGroup = within(qSection).getByRole('group', { name: /Filter questions/i });

    await user.click(within(filterGroup).getByRole('button', { name: /^Open\b.*1$/i }));
    const openCard = qSection.querySelector<HTMLElement>('[data-question-id="q-live-res"]')!;
    await user.click(within(openCard).getByRole('button', { name: /0 answers/i }));
    await user.type(within(openCard).getByLabelText(/Write an answer/i), 'Draft surviving live resolution');

    // Live resolution moves question out of Open, leaving Open empty
    await act(async () => {
      fakeSocket.trigger('question:updated', {
        roomId: 'room-1',
        question: {
          ...qOnlyOpen,
          answerCount: 1,
          acceptedAnswer: makeAcceptedAnswer('msg-accepted', 'Official solution'),
        },
      });
    });

    expect(within(qSection).getByText(/No open questions/i)).toBeInTheDocument();

    // Switch to Resolved -> unsent draft is still intact
    await user.click(within(filterGroup).getByRole('button', { name: /^Resolved\b.*1$/i }));
    const resolvedCard = qSection.querySelector<HTMLElement>('[data-question-id="q-live-res"]')!;
    expect(within(resolvedCard).getByLabelText(/Write an answer/i)).toHaveValue(
      'Draft surviving live resolution',
    );
  });

  it('isolates drafts per question, clears only on successful send, and isolates by user and question lifecycle', async () => {
    const user = userEvent.setup();
    const q1 = makeQ('q-iso-1', { body: 'First question' });
    const q2 = makeQ('q-iso-2', {
      body: 'Second question',
      acceptedAnswer: makeAcceptedAnswer('msg-iso-2', 'Accepted'),
    });
    const onSendAnswer = vi.fn((questionId: string) => questionId === 'q-iso-1');

    const baseProps = {
      selfName: 'Alex Rivera',
      currentUserId: 'user-1',
      isLurking: false,
      canControl: false,
      isLive: true,
      chatLocked: false,
      questions: [q1, q2],
      askedIds: [],
      votedIds: [],
      messages: [],
      outbox: [],
      expandedIds: ['q-iso-1', 'q-iso-2'],
      askAnonymous: false,
      onAskAnonymousChange: () => {},
      onToggleExpand: () => {},
      onAskQuestion: async () => ({ ok: true as const }),
      onVoteQuestion: async () => {},
      onAcceptAnswer: async () => {},
      onSendAnswer,
      onRetryMessage: () => {},
      onDeleteMessage: () => {},
    };

    const { rerender } = render(<QuestionsPanel {...baseProps} />);
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const card1 = qSection.querySelector<HTMLElement>('[data-question-id="q-iso-1"]')!;
    const card2 = qSection.querySelector<HTMLElement>('[data-question-id="q-iso-2"]')!;

    await user.type(within(card1).getByLabelText(/Write an answer/i), 'Draft for Q1');
    await user.type(within(card2).getByLabelText(/Write an answer/i), 'Draft for Q2');

    // Sending on Q2 returns false -> Q2 draft stays
    await user.click(within(card2).getByRole('button', { name: /Send answer/i }));
    expect(within(card2).getByLabelText(/Write an answer/i)).toHaveValue('Draft for Q2');

    // Sending on Q1 returns true -> Q1 draft clears, Q2 draft stays
    await user.click(within(card1).getByRole('button', { name: /Send answer/i }));
    expect(within(card1).getByLabelText(/Write an answer/i)).toHaveValue('');
    expect(within(card2).getByLabelText(/Write an answer/i)).toHaveValue('Draft for Q2');

    // Switching user clears/isolates drafts so user-2 never sees user-1's draft
    rerender(<QuestionsPanel {...baseProps} currentUserId="user-2" selfName="Maya Chen" />);
    const card2User2 = qSection.querySelector<HTMLElement>('[data-question-id="q-iso-2"]')!;
    expect(within(card2User2).getByLabelText(/Write an answer/i)).toHaveValue('');

    // Type as user-2, then simulate room/session change (questions cleared then new room) -> draft does not leak
    await user.type(within(card2User2).getByLabelText(/Write an answer/i), 'User 2 room A draft');
    rerender(<QuestionsPanel {...baseProps} currentUserId="user-2" selfName="Maya Chen" questions={[]} />);
    rerender(<QuestionsPanel {...baseProps} currentUserId="user-2" selfName="Maya Chen" questions={[q2]} />);
    const card2RoomB = qSection.querySelector<HTMLElement>('[data-question-id="q-iso-2"]')!;
    expect(within(card2RoomB).getByLabelText(/Write an answer/i)).toHaveValue('');
  });
});
