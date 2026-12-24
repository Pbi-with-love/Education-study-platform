import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub, type StubResponse } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

const T0 = Date.parse('2026-12-20T10:00:00.000Z');

function makeSnapMessages(count: number, startIdx = 1, startMs = T0) {
  return Array.from({ length: count }, (_, i) => ({
    id: `m-${startIdx + i}`,
    questionId: null as string | null,
    body: `Message ${startIdx + i}`,
    messageType: 'text',
    createdAt: new Date(startMs + (startIdx + i) * 1000).toISOString(),
    senderUserId: fixtureOtherUser.id,
    senderName: fixtureOtherUser.displayName,
    senderAvatarUrl: fixtureOtherUser.avatarUrl,
    reactions: [] as { reaction: string; userId: string; username: string }[],
  }));
}

describe('Spec 027b: Chat history UI', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken('tok-hist');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-hist-2', user: fixtureUser },
      },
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

  async function enterWithSnapshot(
    user: ReturnType<typeof userEvent.setup>,
    overrides: Partial<RoomSnapshot>,
  ) {
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user);
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({ ...fixtureSnapshot, ...overrides });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  function getChatList(): HTMLDivElement {
    const aside = screen.getByText('Live Chat').closest('aside')!;
    return aside.querySelector('.overflow-y-auto') as HTMLDivElement;
  }

  it('loads older messages via button, keeps focus while loading, moves focus to start text, and announces politely', async () => {
    const user = userEvent.setup();
    const snap50 = makeSnapMessages(50, 51);
    const olderPage = makeSnapMessages(50, 1);

    let resolveOlder!: (v: StubResponse) => void;
    stub.setRoute('GET', '/api/rooms/room-1/messages?before=m-51', () => {
      return new Promise<StubResponse>((resolve) => {
        resolveOlder = resolve;
      });
    });

    await enterWithSnapshot(user, { messages: snap50 });

    const loadBtn = screen.getByRole('button', { name: 'Load older messages' });
    await user.click(loadBtn);

    // Keeps focus while showing "Loading..."
    expect(screen.getByRole('button', { name: 'Loading...' })).toHaveFocus();

    await act(async () => {
      resolveOlder({ status: 200, body: { ok: true, messages: olderPage, hasMore: false } });
    });

    expect(await screen.findByText('Message 1')).toBeInTheDocument();
    const startText = screen.getByText('This is the start of the chat.');
    expect(startText).toBeInTheDocument();
    expect(startText).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Load older messages' })).toBeNull();

    // Polite live region (not role="status") announced start/loaded without message bodies
    const aside = screen.getByText('Live Chat').closest('aside')!;
    expect(aside.querySelector('[role="status"]')).toBeNull();
    const liveRegions = aside.querySelectorAll('[aria-live="polite"]');
    const historyLive = liveRegions[liveRegions.length - 1];
    expect(historyLive.textContent).not.toContain('Message 1');
  });

  it('scrolls within 100px triggers one request for many scroll events, no request while offline, failure shows Try again and scroll does not retry', async () => {
    const user = userEvent.setup();
    const snap50 = makeSnapMessages(50, 51);
    let resolveFail!: (v: StubResponse) => void;
    let callCount = 0;

    stub.setRoute('GET', '/api/rooms/room-1/messages?before=m-51', () => {
      callCount += 1;
      return new Promise<StubResponse>((resolve) => {
        resolveFail = resolve;
      });
    });

    await enterWithSnapshot(user, { messages: snap50 });

    const list = getChatList();
    Object.defineProperty(list, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(list, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(list, 'scrollTop', { value: 50, writable: true, configurable: true });

    // Many scroll events -> only one request
    fireEvent.scroll(list);
    fireEvent.scroll(list);
    fireEvent.scroll(list);
    expect(callCount).toBe(1);
    screen.getByRole('button', { name: 'Loading...' }).focus();

    // Fail the request
    await act(async () => {
      resolveFail({ status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } });
    });

    expect(await within(list).findByText('We could not load older messages.')).toBeInTheDocument();
    const tryAgainBtn = screen.getByRole('button', { name: 'Try again' });
    expect(tryAgainBtn).toBeInTheDocument();
    expect(tryAgainBtn).toHaveFocus();

    // Scrolling does NOT retry after failure
    fireEvent.scroll(list);
    expect(callCount).toBe(1);

    // Clicking Try again retries
    stub.setRoute('GET', '/api/rooms/room-1/messages?before=m-51', {
      status: 200,
      body: { ok: true, messages: makeSnapMessages(10, 41), hasMore: true },
    });
    await user.click(tryAgainBtn);
    expect(await screen.findByText('Message 41')).toBeInTheDocument();

    // Offline: scrolling does not start a request
    const callsBeforeOffline = stub.calls.filter((c) => c.path.startsWith('/api/rooms/room-1/messages')).length;
    fakeSocket.connectMode = 'manual';
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });
    fireEvent.scroll(list);
    const callsAfterOffline = stub.calls.filter((c) => c.path.startsWith('/api/rooms/room-1/messages')).length;
    expect(callsAfterOffline).toBe(callsBeforeOffline);
  });

  it('does not move focus to the start text after the person clicked elsewhere', async () => {
    const user = userEvent.setup();
    let resolveOlder!: (v: StubResponse) => void;
    stub.setRoute('GET', '/api/rooms/room-1/messages?before=m-51', () => {
      return new Promise<StubResponse>((resolve) => {
        resolveOlder = resolve;
      });
    });
    await enterWithSnapshot(user, { messages: makeSnapMessages(50, 51) });

    await user.click(screen.getByRole('button', { name: 'Load older messages' }));
    // As a browser does it: pointerdown on plain text, then a blur with no focusin.
    fireEvent.pointerDown(screen.getByText('Message 51'));
    (document.activeElement as HTMLElement).blur();
    await act(async () => {
      resolveOlder({ status: 200, body: { ok: true, messages: makeSnapMessages(1, 50), hasMore: false } });
    });

    expect(await within(getChatList()).findByText('This is the start of the chat.')).not.toHaveFocus();
  });

  it('loads an older answer under its question and replaces old unloaded copy', async () => {
    const user = userEvent.setup();
    const q1: Question = {
      id: 'q-1',
      body: 'How does Dijkstra work?',
      isAnonymous: false,
      author: { userId: fixtureOtherUser.id, displayName: 'Maya Chen', avatarUrl: '' },
      createdAt: new Date(T0).toISOString(),
      voteCount: 1,
      answerCount: 1,
      acceptedAnswer: null,
    };
    const snap50 = makeSnapMessages(50, 2);
    const oldAnswer = {
      ...makeSnapMessages(1, 1)[0],
      id: 'ans-old-1',
      questionId: 'q-1',
      body: 'Use a min-heap priority queue.',
    };

    stub.setRoute('GET', '/api/rooms/room-1/messages?before=m-2', {
      status: 200,
      body: { ok: true, messages: [oldAnswer], hasMore: false },
    });

    await enterWithSnapshot(user, { messages: snap50, questions: [q1] });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const qSection = screen.getByRole('region', { name: 'Questions' });
    await user.click(within(qSection).getByRole('button', { name: /1 answer/i }));

    expect(within(qSection).getByText('Showing 0 of 1 answers.')).toBeInTheDocument();
    expect(within(qSection).queryByText(/Older ones are no longer loaded/i)).toBeNull();

    await user.click(within(qSection).getByRole('button', { name: 'Load older messages' }));
    expect(await within(qSection).findByText('Use a min-heap priority queue.')).toBeInTheDocument();
  });

  it('shows "Go to newest" when scrolled up more than 80px and jumps to bottom on click', async () => {
    const user = userEvent.setup();
    const snap50 = makeSnapMessages(50, 1);
    await enterWithSnapshot(user, { messages: snap50 });

    const list = getChatList();
    Object.defineProperty(list, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(list, 'scrollHeight', { value: 2000, configurable: true });
    let topVal = 1600;
    Object.defineProperty(list, 'scrollTop', {
      get: () => topVal,
      set: (v: number) => {
        topVal = v;
      },
      configurable: true,
    });

    // Scroll up > 80px from bottom (1600 - 1400 = 200px)
    topVal = 1400;
    fireEvent.scroll(list);

    const goBtn = await screen.findByRole('button', { name: 'Go to newest' });
    expect(goBtn).toBeInTheDocument();

    await user.click(goBtn);
    expect(topVal).toBe(2000);
    expect(screen.queryByRole('button', { name: 'Go to newest' })).toBeNull();
  });

  it('shows "This message has been deleted." with Delete and no Retry on MESSAGE_NOT_FOUND', async () => {
    const user = userEvent.setup();
    await enterWithSnapshot(user, { messages: makeSnapMessages(2, 1) });

    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'Soon deleted');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'MESSAGE_NOT_FOUND',
        message: 'Message not found.',
      });
    });

    expect(await screen.findByText('This message has been deleted.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Delete$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Retry$/i })).toBeNull();
  });

  it('keeps the end of the list in view when the message at the bottom fails', async () => {
    const user = userEvent.setup();
    await enterWithSnapshot(user, { messages: makeSnapMessages(10, 1) });

    const list = getChatList();
    let height = 2000;
    let top = 1600;
    Object.defineProperty(list, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(list, 'scrollHeight', { get: () => height, configurable: true });
    Object.defineProperty(list, 'scrollTop', {
      get: () => top,
      set: (v: number) => {
        top = v;
      },
      configurable: true,
    });

    await user.type(screen.getByPlaceholderText('Send a message...'), 'Will fail');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(top).toBe(2000);

    // "Not sent", "Retry" and "Delete" make the entry taller.
    height = 2070;
    await act(async () => {
      fakeSocket.answerLastAck('chat:send', { ok: false, code: 'INTERNAL', message: 'Nope.' });
    });

    expect(screen.getByRole('button', { name: /^Retry$/i })).toBeInTheDocument();
    expect(top).toBe(2070);
  });

  it('keeps focus in the chat when "Go to newest" goes away after Enter', async () => {
    const user = userEvent.setup();
    await enterWithSnapshot(user, { messages: makeSnapMessages(50, 1) });

    const list = getChatList();
    let top = 1400;
    Object.defineProperty(list, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(list, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(list, 'scrollTop', {
      get: () => top,
      set: (v: number) => {
        top = v;
      },
      configurable: true,
    });
    fireEvent.scroll(list);

    (await screen.findByRole('button', { name: 'Go to newest' })).focus();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('button', { name: 'Go to newest' })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByText('Live Chat').closest('aside')).toContainElement(
      document.activeElement as HTMLElement,
    );
  });

  it('keeps focus in the question when its "Load older messages" goes away after Enter', async () => {
    const user = userEvent.setup();
    const q1: Question = {
      id: 'q-1',
      body: 'How does Dijkstra work?',
      isAnonymous: false,
      author: { userId: fixtureOtherUser.id, displayName: 'Maya Chen', avatarUrl: '' },
      createdAt: new Date(T0).toISOString(),
      voteCount: 1,
      answerCount: 1,
      acceptedAnswer: null,
    };
    const oldAnswer = { ...makeSnapMessages(1, 1)[0], id: 'ans-old-1', questionId: 'q-1', body: 'Min-heap.' };
    stub.setRoute('GET', '/api/rooms/room-1/messages?before=m-2', {
      status: 200,
      body: { ok: true, messages: [oldAnswer], hasMore: false },
    });
    await enterWithSnapshot(user, { messages: makeSnapMessages(50, 2), questions: [q1] });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const section = screen.getByRole('region', { name: 'Questions' });
    await user.click(within(section).getByRole('button', { name: /1 answer/i }));
    within(section).getByRole('button', { name: 'Load older messages' }).focus();
    await user.keyboard('{Enter}');

    expect(await within(section).findByText('Min-heap.')).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: 'Load older messages' })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(section).toContainElement(document.activeElement as HTMLElement);
  });

  it('gives up on an older page after 10 s and offers "Try again"', async () => {
    const user = userEvent.setup();
    await enterWithSnapshot(user, { messages: makeSnapMessages(50, 51) });

    // The stub never answers; like fetch, it rejects when the request is aborted.
    const stubFetch = globalThis.fetch;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      })) as typeof fetch;
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Load older messages' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(9_999);
      });
      expect(screen.getByRole('button', { name: 'Loading...' })).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
      globalThis.fetch = stubFetch;
    }
  });
});
