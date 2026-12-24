import React from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import { render } from '../helpers/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import App from '../../src/App';
import Login from '../../src/pages/Login';
import Explore from '../../src/pages/Explore';
import Dashboard from '../../src/pages/Dashboard';
import StudyRoom from '../../src/pages/StudyRoom';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureRoomJoinedPayload,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

const FORBIDDEN_COPY = [/\bAI\b/, /co-?pilot/i, /NexusAI/];

function expectNoForbiddenAiCopy(text: string) {
  for (const pattern of FORBIDDEN_COPY) {
    expect(text).not.toMatch(pattern);
  }
}

describe('Spec 005: remove AI and anonymous questions', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('spec-005-tok');
    stub = installFetchStub({
      'POST /api/auth/refresh': { status: 401, body: { ok: false, message: 'No session' } },
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
      'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
      'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': {
        status: 200,
        body: {
          ...fixtureJoinResponse,
          messages: [
            ...fixtureJoinResponse.messages,
            {
              id: 'msg-ai-1',
              body: 'Old AI hint',
              messageType: 'ai',
              senderUserId: null,
              senderName: null,
              senderAvatarUrl: null,
              createdAt: '2026-12-20T10:06:00.000Z',
            },
          ],
        },
      },
      'POST /api/rooms/room-1/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('Landing (via App logged out) contains no AI, co-pilot, or NexusAI copy', async () => {
    setAccessToken(null);
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/THE NEXUS OF/i)).toBeInTheDocument();
    });

    expectNoForbiddenAiCopy(document.body.textContent ?? '');
  });

  it('Login contains no AI, co-pilot, or NexusAI copy', () => {
    render(
      <Login
        mode="login"
        onModeChange={() => {}}
        onBack={() => {}}
        onSubmit={async () => {}}
        isSubmitting={false}
        errorMessage=""
      />,
    );

    expect(screen.getByText(/Enter your/i)).toBeInTheDocument();
    expectNoForbiddenAiCopy(document.body.textContent ?? '');
  });

  it('Dashboard contains no AI, co-pilot, or NexusAI copy', async () => {
    render(<Dashboard currentUser={fixtureUser} />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expectNoForbiddenAiCopy(document.body.textContent ?? '');
  });

  it('Dashboard fallback recap contains no AI copy when metrics and profile are empty', async () => {
    stub.setRoute('GET', '/api/users/metrics', { status: 500, body: { ok: false } });
    stub.setRoute('GET', '/api/users/profile', { status: 500, body: { ok: false } });
    stub.setRoute('GET', '/api/users/achievements', { status: 200, body: { ok: true, achievements: [] } });
    stub.setRoute('GET', '/api/users/skill-tree', { status: 200, body: { ok: true, skills: [] } });

    render(<Dashboard currentUser={fixtureUser} />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expectNoForbiddenAiCopy(document.body.textContent ?? '');
  });

  it('Explore knowledge feed renders ai-typed item body without an AI pill', async () => {
    render(
      <Explore
        setScreen={() => {}}
        currentUser={fixtureUser}
        searchQuery=""
        setSearchQuery={() => {}}
      />,
    );

    expect(
      await screen.findByText('Use BFS for unweighted shortest paths in O(V + E) time.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('AI', { exact: true })).toBeNull();
  });

  it('StudyRoom renders old ai history in Live Chat with reactions, omits AI/Questions UI, ignores removed events, and emits only non-AI/non-question events', async () => {
    const user = userEvent.setup();
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);

    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));

    await waitFor(() => {
      expect(stub.calls.some((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join')).toBe(
        true,
      );
    });

    await act(async () => {
      fakeSocket.trigger('room:joined', fixtureRoomJoinedPayload);
    });

    // Old 'ai' history message renders inside Live Chat with null sender fields and reaction bar
    const liveChatAside = screen.getByText('Live Chat').closest('aside') as HTMLElement;
    expect(liveChatAside).toBeTruthy();

    const oldAiBody = await within(liveChatAside).findByText('Old AI hint');
    expect(oldAiBody).toBeInTheDocument();

    // Find the message wrapper that contains both the body and the reaction buttons
    let messageWrapper: HTMLElement | null = oldAiBody.parentElement;
    while (messageWrapper && messageWrapper !== liveChatAside) {
      const buttons = within(messageWrapper).queryAllByRole('button');
      if (buttons.some((b) => b.textContent?.includes('👍'))) break;
      messageWrapper = messageWrapper.parentElement;
    }
    expect(messageWrapper).toBeTruthy();
    expect(within(messageWrapper!).getByRole('button', { name: /👍/ })).toBeInTheDocument();
    expect(within(messageWrapper!).getByRole('button', { name: /🤯/ })).toBeInTheDocument();
    expect(within(messageWrapper!).getByRole('button', { name: /❓/ })).toBeInTheDocument();

    // No Questions / Room AI / My AI / AI buttons, no fixture question body, no NexusAI text
    expect(screen.queryByRole('button', { name: /^Questions$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Room AI/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /My AI/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^AI$/ })).toBeNull();
    expect(screen.queryByText('When should we prefer Dijkstra over Bellman-Ford?')).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(/NexusAI/);

    // Push removed server events with plausible payloads -> no error, none of their bodies appear
    await act(async () => {
      fakeSocket.trigger('ai:room:new', {
        id: 'ai-room-99',
        roomId: 'room-1',
        sessionId: 'session-1',
        body: 'Injected room AI reply',
        createdAt: '2026-12-20T10:12:00.000Z',
        senderUserId: null,
        senderName: 'NexusAI',
        senderAvatarUrl: null,
        messageType: 'ai',
      });
      fakeSocket.trigger('ai:private:new', {
        id: 'ai-priv-99',
        body: 'Injected private AI reply',
        createdAt: '2026-12-20T10:12:05.000Z',
      });
      fakeSocket.trigger('question:new', {
        id: 'q-99',
        body: 'Injected anonymous question body',
        isAnonymous: true,
        senderName: 'Anonymous',
        voteCount: 0,
        createdAt: '2026-12-20T10:12:10.000Z',
      });
      fakeSocket.trigger('question:upvoted', {
        roomId: 'room-1',
        questionId: 'q-99',
        voteCount: 4,
      });
    });

    expect(screen.queryByText('Injected room AI reply')).toBeNull();
    expect(screen.queryByText('Injected private AI reply')).toBeNull();
    expect(screen.queryByText('Injected anonymous question body')).toBeNull();

    // Send a chat message, toggle a reaction, leave via quiz (Skip)
    const chatInput = screen.getByPlaceholderText('Send a message...');
    const chatForm = chatInput.closest('form')!;
    const submitBtn = chatForm.querySelector('button[type="submit"]') as HTMLButtonElement;
    await user.type(chatInput, 'Still works great!');
    await user.click(submitBtn);

    await user.click(within(messageWrapper!).getByRole('button', { name: /👍/ }));

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    expect(await screen.findByText('Quick Post-Session Check')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Skip$/i }));

    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:leave')).toBe(true);
    });

    expect(fakeSocket.emitted.some((e) => e.event === 'chat:send')).toBe(true);
    expect(fakeSocket.emitted.some((e) => e.event === 'reaction:send')).toBe(true);
    const forbiddenEmits = fakeSocket.emitted.filter(
      (e) => e.event.startsWith('ai:') || e.event.startsWith('question:'),
    );
    expect(forbiddenEmits).toEqual([]);
  });
});
