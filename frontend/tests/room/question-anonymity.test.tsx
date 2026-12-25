import React from 'react';
import { act, cleanup, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser, LiveParticipant, Question, RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../helpers/room';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureSnapshot,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

const userA: AuthUser = {
  id: 'user-a',
  email: 'alice@example.com',
  username: 'alice',
  displayName: 'Alice Alpha',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alice',
  headline: 'Systems',
  level: 3,
};

const userB: AuthUser = {
  id: 'user-b',
  email: 'bob@example.com',
  username: 'bob',
  displayName: 'Bob Beta',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=bob',
  headline: 'Graphs',
  level: 5,
};

const userC: AuthUser = {
  id: 'user-c',
  email: 'carol@example.com',
  username: 'carol',
  displayName: 'Carol Viewer',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=carol',
  headline: 'Algorithms',
  level: 2,
};

const participantsABC: LiveParticipant[] = [
  {
    ...userA,
    userId: userA.id,
    role: 'host',
    connected: true,
    socketId: 'sock-a',
    isMicOn: false,
    isCameraOn: false,
    isScreenSharing: false,
    status: 'coding',
  },
  {
    ...userB,
    userId: userB.id,
    role: 'member',
    connected: true,
    socketId: 'sock-b',
    isMicOn: false,
    isCameraOn: false,
    isScreenSharing: false,
    status: 'reading',
  },
  {
    ...userC,
    userId: userC.id,
    role: 'member',
    connected: true,
    socketId: 'sock-c',
    isMicOn: false,
    isCameraOn: false,
    isScreenSharing: false,
    status: 'reading',
  },
];

function makeAnonQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: 'q-anon-1',
    body: 'Why does Dijkstra fail with negative edges?',
    isAnonymous: true,
    author: null,
    createdAt: '2026-12-20T10:15:00.000Z',
    voteCount: 0,
    answerCount: 0,
    acceptedAnswer: null,
    ...overrides,
  };
}

// Radix numbers these per mount; only the generated value is replaced.
function withoutGeneratedIds(html: string): string {
  return html.replace(/\b(id|aria-controls|aria-labelledby)="radix-_r_[0-9a-z]+_"/g, '$1="radix-ID"');
}

describe('Spec 027: Question anonymity guarantee', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    localStorage.clear();
    setAccessToken('tok-anon');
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
    cleanup();
    localStorage.clear();
    setAccessToken(null);
    stub.restore();
  });

  async function renderQuestionsPanelAs(
    viewer: AuthUser,
    snapshotOverrides: Partial<RoomSnapshot>,
    withMenu = false,
  ): Promise<string> {
    const user = userEvent.setup();
    render(<StudyRoom currentUser={viewer} onRequireLogin={() => {}} />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user);
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({
        ...fixtureSnapshot,
        participants: participantsABC,
        ...snapshotOverrides,
      });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    const qTab = screen.getByRole('tab', { name: /Questions/i });
    await user.click(qTab);
    const section = screen.getByRole('region', { name: 'Questions' });
    // The answers toggle, not the actions menu trigger (which also has aria-expanded).
    const expandBtn = section.querySelector<HTMLButtonElement>(
      'button[aria-expanded]:not([aria-haspopup])',
    );
    if (expandBtn && expandBtn.getAttribute('aria-expanded') === 'false') {
      await user.click(expandBtn);
    }
    if (!withMenu) return withoutGeneratedIds(section.innerHTML);
    // The menu renders outside the section, so it is added to the compared HTML.
    await user.click(within(section).getAllByRole('button', { name: /^Actions for/ })[0]);
    const menu = await screen.findByRole('menu');
    return withoutGeneratedIds(section.innerHTML + menu.outerHTML);
  }

  it('produces identical HTML for another member whether A or B asked, across ask, vote, answer, and accept', async () => {
    const qBase = makeAnonQuestion();

    // 1. Just asked
    const htmlAskA = await renderQuestionsPanelAs(userC, {
      questions: [qBase],
      myQuestions: { askedIds: [], votedIds: [] },
    }, true);
    cleanup();
    window.history.replaceState(null, '', '/rooms');
    fakeSocket.reset();
    const htmlAskB = await renderQuestionsPanelAs(userC, {
      questions: [qBase],
      myQuestions: { askedIds: [], votedIds: [] },
    }, true);
    expect(htmlAskA).toBe(htmlAskB);
    // The comparison must still see a changed name, menu entry or user id.
    expect(htmlAskA).toContain('Carol Viewer');
    expect(htmlAskA).toContain('Report');
    for (const changed of [
      htmlAskA.replace('Carol Viewer', 'Bob Beta'),
      htmlAskA.replace('Report', 'Delete'),
      htmlAskA.replace('data-question-id="q-anon-1"', 'data-question-id="q-anon-1" data-user-id="user-a"'),
    ]) {
      expect(withoutGeneratedIds(changed)).not.toBe(htmlAskB);
    }
    expect(htmlAskA).toContain('Anonymous');
    expect(htmlAskA).not.toContain('Alice Alpha');
    expect(htmlAskA).not.toContain('Bob Beta');
    expect(htmlAskA).not.toContain('user-a');
    expect(htmlAskA).not.toContain('user-b');
    expect(htmlAskA).not.toContain('Asked by you');
    cleanup();
    window.history.replaceState(null, '', '/rooms');
    fakeSocket.reset();

    // 2. After vote, answer, and accept (same visible message & acceptedAnswer)
    const answerMsg = {
      id: 'msg-ans-1',
      questionId: 'q-anon-1',
      body: 'Because greedy relaxation assumes non-negative weights.',
      messageType: 'text',
      createdAt: '2026-12-20T10:16:00.000Z',
      senderUserId: userC.id,
      senderName: userC.displayName,
      senderAvatarUrl: userC.avatarUrl,
      reactions: [],
    };
    const qAccepted = makeAnonQuestion({
      voteCount: 2,
      answerCount: 1,
      acceptedAnswer: {
        messageId: answerMsg.id,
        body: answerMsg.body,
        createdAt: answerMsg.createdAt,
        senderUserId: userC.id,
        senderName: userC.displayName,
        senderAvatarUrl: userC.avatarUrl ?? '',
      },
    });

    const htmlAfterA = await renderQuestionsPanelAs(userC, {
      questions: [qAccepted],
      messages: [answerMsg],
      myQuestions: { askedIds: [], votedIds: ['q-anon-1'] },
    }, true);
    cleanup();
    window.history.replaceState(null, '', '/rooms');
    fakeSocket.reset();
    const htmlAfterB = await renderQuestionsPanelAs(userC, {
      questions: [qAccepted],
      messages: [answerMsg],
      myQuestions: { askedIds: [], votedIds: ['q-anon-1'] },
    }, true);
    expect(htmlAfterA).toBe(htmlAfterB);
    expect(htmlAfterA).not.toContain('Alice Alpha');
    expect(htmlAfterA).not.toContain('Bob Beta');
  });

  it('never marks an answer as being from the asker, even on a named question', async () => {
    const namedQ: Question = {
      id: 'q-named-1',
      body: 'How does topological sort work?',
      isAnonymous: false,
      author: {
        userId: userA.id,
        displayName: userA.displayName,
        avatarUrl: userA.avatarUrl ?? '',
      },
      createdAt: '2026-12-20T10:15:00.000Z',
      voteCount: 0,
      answerCount: 1,
      acceptedAnswer: null,
    };
    const selfAnswer = {
      id: 'msg-self-ans',
      questionId: 'q-named-1',
      body: 'Kahn algorithm uses in-degrees.',
      messageType: 'text',
      createdAt: '2026-12-20T10:16:00.000Z',
      senderUserId: userA.id,
      senderName: userA.displayName,
      senderAvatarUrl: userA.avatarUrl,
      reactions: [],
    };

    const html = await renderQuestionsPanelAs(userC, {
      questions: [namedQ],
      messages: [selfAnswer],
      myQuestions: { askedIds: [], votedIds: [] },
    });
    expect(html).not.toMatch(/asker|author|op\b/i);
  });

  it('as the asker, shows Asked by you, guessing note before sending, and keeps storage, URL, and console clean', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const user = userEvent.setup();
      render(<StudyRoom currentUser={userA} onRequireLogin={() => {}} />);
      expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
      await joinFromLobby(user);
      await waitFor(() => {
        expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
      });
      await act(async () => {
        fakeSocket.answerJoin({
          ...fixtureSnapshot,
          participants: participantsABC,
          questions: [makeAnonQuestion()],
          myQuestions: { askedIds: ['q-anon-1'], votedIds: [] },
        });
      });

      await user.click(screen.getByRole('tab', { name: /Questions/i }));
      expect(screen.getByText('Asked by you')).toBeInTheDocument();

      // Switch to Anonymously -> guessing note visible before sending
      await user.click(screen.getByRole('radio', { name: /Anonymously/i }));
      expect(
        screen.getByText(
          'Nobody in the room can see your name, not even the host. In a small room, people may still guess it was you. If you answer your own question, that answer shows your name.',
        ),
      ).toBeInTheDocument();

      const draft = 'My secret anonymous draft';
      await user.type(screen.getByLabelText(/Ask a question/i), draft);

      // localStorage, URL, and console must contain none of askedIds, votedIds, or drafts
      expect(localStorage.length).toBe(0);
      expect(window.location.href).not.toContain('q-anon-1');
      expect(window.location.href).not.toContain('secret');

      const allConsoleText = [
        ...logSpy.mock.calls,
        ...infoSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errSpy.mock.calls,
      ]
        .flat()
        .map(String)
        .join(' ');
      expect(allConsoleText).not.toContain('q-anon-1');
      expect(allConsoleText).not.toContain(draft);
    } finally {
      logSpy.mockRestore();
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
