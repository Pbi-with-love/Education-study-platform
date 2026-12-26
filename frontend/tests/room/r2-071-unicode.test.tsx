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
  body: string,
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

describe('Spec 071 regression: Unicode caseless literal substring search (Greek sigma & metacharacters)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    localStorage.clear();
    sessionStorage.clear();
    setAccessToken('tok-071-unicode');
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

  function getQuestionIdsInOrder(qSection: HTMLElement): string[] {
    return Array.from(qSection.querySelectorAll<HTMLElement>('[data-question-id]')).map(
      (el) => el.dataset.questionId ?? '',
    );
  }

  it('matches Greek prefix ΚΟΣ and sigma variants (Σ/σ/ς) across both question body and accepted answer text', async () => {
    const user = userEvent.setup();
    const qGreekBody = makeQ('q-greek-body', {
      body: 'ΚΟΣΜΟΣ and graph traversal',
      voteCount: 3,
      createdAt: '2026-12-20T10:01:00.000Z',
    });
    const qGreekAnswer = makeQ('q-greek-answer', {
      body: 'Unrelated English prompt',
      voteCount: 2,
      createdAt: '2026-12-20T10:02:00.000Z',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('m-greek-1', 'Explains ΚΟΣΜΟΣ and τελος clearly.'),
    });
    const qLowerSigma = makeQ('q-lower-sigma', {
      body: 'Lowercase κοσμος variant',
      voteCount: 1,
      createdAt: '2026-12-20T10:03:00.000Z',
    });
    const qOther = makeQ('q-other', {
      body: 'Binary heap basics',
      voteCount: 5,
      createdAt: '2026-12-20T10:00:00.000Z',
    });

    await enterRoom(user, {
      questions: [qGreekBody, qGreekAnswer, qLowerSigma, qOther],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    // Uppercase Greek prefix ΚΟΣ (lowercases with final ς) must match ΚΟΣΜΟΣ (medial σ) in both fields
    for (const query of ['ΚΟΣ', '  ΚΟΣ  ', 'κος', 'κοσ', 'Κος']) {
      await user.clear(searchInput);
      await user.type(searchInput, query);
      expect(getQuestionIdsInOrder(qSection), `query "${query}" should match all three`).toEqual([
        'q-greek-body',
        'q-lower-sigma',
        'q-greek-answer',
      ]);
    }

    // Medial sigma query matches final sigma in accepted answer (τελος vs τελοσ / ΤΕΛΟΣ)
    for (const query of ['τελοσ', 'ΤΕΛΟΣ', 'τελος']) {
      await user.clear(searchInput);
      await user.type(searchInput, query);
      expect(getQuestionIdsInOrder(qSection), `query "${query}" should match q-greek-answer`).toEqual([
        'q-greek-answer',
      ]);
    }
  });

  it('uses consistent Unicode caseless matching for chat focus reveal without clearing matching Greek search', async () => {
    const user = userEvent.setup();
    const qGreek = makeQ('q-greek-target', {
      body: 'ΚΟΣΜΟΣ shortest path',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('msg-greek-ans', 'Accepted ΚΟΣΜΟΣ explanation'),
    });
    const qOther = makeQ('q-non-greek', {
      body: 'Binary heap basics',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('msg-heap-ans', 'Use a binary heap.'),
    });
    const msgGreek = {
      id: 'msg-greek-ans',
      questionId: 'q-greek-target',
      body: 'Accepted ΚΟΣΜΟΣ explanation',
      messageType: 'text',
      createdAt: '2026-12-20T10:14:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
    };
    const msgHeap = {
      id: 'msg-heap-ans',
      questionId: 'q-non-greek',
      body: 'Use a binary heap.',
      messageType: 'text',
      createdAt: '2026-12-20T10:15:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
    };

    await enterRoom(user, {
      questions: [qGreek, qOther],
      messages: [msgGreek, msgHeap],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    // Search ΚΟΣ -> q-greek-target is already visible
    await user.type(searchInput, 'ΚΟΣ');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-greek-target']);

    // Focus request for q-greek-target keeps search intact and focuses it
    await user.click(screen.getByRole('tab', { name: /^Chat$/i }));
    await user.click(screen.getByRole('button', { name: /Answer to: ΚΟΣΜΟΣ shortest path/i }));

    expect(searchInput).toHaveValue('ΚΟΣ');
    const greekCard = qSection.querySelector<HTMLElement>('[data-question-id="q-greek-target"]')!;
    await waitFor(() => {
      expect(
        within(greekCard).getByRole('button', { name: /1 answer/i, expanded: true }),
      ).toHaveFocus();
    });

    // Focus request for hidden q-non-greek clears ΚΟΣ search, reveals it, and allows typing ΚΟΣ again
    await user.click(screen.getByRole('tab', { name: /^Chat$/i }));
    await user.click(screen.getByRole('button', { name: /Answer to: Binary heap basics/i }));

    expect(searchInput).toHaveValue('');
    const heapCard = qSection.querySelector<HTMLElement>('[data-question-id="q-non-greek"]')!;
    await waitFor(() => {
      expect(
        within(heapCard).getByRole('button', { name: /1 answer/i, expanded: true }),
      ).toHaveFocus();
    });

    await user.type(searchInput, 'ΚΟΣ');
    expect(searchInput).toHaveValue('ΚΟΣ');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-greek-target']);
  });

  it('preserves NFC/NFD normalization, whitespace trimming, and literal handling of regex metacharacters', async () => {
    const user = userEvent.setup();
    const qSpecial = makeQ('q-special', {
      body: 'Complexity [a-z]+ and C++ $100 (foo|bar)? a\\b',
      voteCount: 2,
      createdAt: '2026-12-20T10:01:00.000Z',
    });
    const qNfc = makeQ('q-nfc', {
      body: 'Résumé de café',
      voteCount: 1,
      createdAt: '2026-12-20T10:02:00.000Z',
      answerCount: 1,
      acceptedAnswer: makeAcceptedAnswer('m-nfc', 'Use ^start$ and .* literally.'),
    });

    await enterRoom(user, {
      questions: [qSpecial, qNfc],
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    const searchInput = within(qSection).getByLabelText(/Search loaded questions/i);

    // NFD decomposed query matches NFC question body
    await user.type(searchInput, '  cafe\u0301  ');
    expect(getQuestionIdsInOrder(qSection)).toEqual(['q-nfc']);

    // Regex metacharacters match literally and never act as wildcards
    const literalQueries: Array<[string, string[]]> = [
      ['[a-z]+', ['q-special']],
      ['C++', ['q-special']],
      ['$100', ['q-special']],
      ['(foo|bar)?', ['q-special']],
      ['a\\b', ['q-special']],
      ['^start$', ['q-nfc']],
      ['.*', ['q-nfc']],
      ['[invalid-regex', []],
    ];

    for (const [query, expected] of literalQueries) {
      await user.clear(searchInput);
      // Use paste/type safe input for bracket/backslash characters
      await user.click(searchInput);
      await user.paste(query);
      expect(getQuestionIdsInOrder(qSection), `literal query "${query}"`).toEqual(expected);
    }
  });
});
