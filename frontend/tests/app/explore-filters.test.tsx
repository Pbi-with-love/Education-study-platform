import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { Room } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { setAccessToken } from '../../src/lib/http';
import { answerJoin, installAppStub, renderAt } from '../helpers/app';
import {
  fixtureHistoryRoom,
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixturePublicRoom,
} from '../helpers/fixtures';

const header = () => within(document.querySelector('header')!);
const searchBox = () => header().getByPlaceholderText('Search topics or rooms...');
const listHeading = () => screen.getByRole('heading', { name: 'Study rooms' });
const lastSession = fixtureLastSession.room!;

describe('spec 028: Explore filters and Rejoin', () => {
  let stub: ReturnType<typeof installAppStub>;
  let user: UserEvent;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
    user = userEvent.setup();
    rooms([fixturePublicRoom]);
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
  });

  function rooms(publicRooms: Room[], hasMore = false) {
    const route = { status: 200, body: { ...fixtureLobby, publicRooms, hasMore } };
    stub.setRoute('GET', '/api/rooms', route);
    stub.setRoute('GET', '/api/rooms?*', route);
  }
  const roomCalls = () =>
    stub.calls.filter((c) => c.method === 'GET' && /^\/api\/rooms(\?|$)/.test(c.path));
  const lastQuery = () =>
    Object.fromEntries(new URL(roomCalls().at(-1)!.path, 'http://x').searchParams);
  const urlQuery = () => Object.fromEntries(new URLSearchParams(window.location.search));

  async function open(search = '') {
    const view = renderAt(`/explore${search}`);
    await screen.findByRole('heading', { name: 'Study rooms' });
    return view;
  }

  async function choose(filter: string, option: string) {
    await user.click(screen.getByRole('combobox', { name: filter }));
    await user.click(await screen.findByRole('option', { name: option }));
  }

  it('asks for exactly /api/rooms?sort=for_you without filters', async () => {
    await open();
    expect(roomCalls().map((c) => c.path)).toEqual(['/api/rooms?sort=for_you']);
  });

  it('restores every filter from the URL and sends it to the server', async () => {
    const search = '?q=graph&topic=algorithms&level=advanced&state=break&page=2';
    await open(search);

    expect(lastQuery()).toEqual({
      q: 'graph',
      topic: 'algorithms',
      level: 'advanced',
      state: 'break',
      page: '2',
      sort: 'for_you',
    });
    expect(searchBox()).toHaveValue('graph');
    expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveTextContent('Algorithms');
    expect(screen.getByRole('combobox', { name: 'Level' })).toHaveTextContent(/advanced/i);
    expect(screen.getByRole('combobox', { name: 'State' })).toHaveTextContent('On a break');
  });

  it('shows what the server answers, without filtering it again', async () => {
    await open('?q=nothing-like-this&level=advanced');
    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();
  });

  it('ignores an unknown level, state and page', async () => {
    await open('?level=expert&state=live&page=0');

    expect(roomCalls().map((c) => c.path)).toEqual(['/api/rooms?sort=for_you']);
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('keeps an unknown topic visible in its control', async () => {
    await open('?topic=no-such-topic');

    expect(lastQuery()).toEqual({ topic: 'no-such-topic', sort: 'for_you' });
    expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveTextContent('no-such-topic');
  });

  it.each([
    ['Topic', 'Algorithms', { topic: 'algorithms' }],
    ['Level', 'Beginner', { level: 'beginner' }],
    ['State', 'Focusing', { state: 'focusing' }],
  ])('choosing a %s puts it in the URL and the request and starts at page 1', async (filter, option, query) => {
    rooms([fixturePublicRoom], true);
    await open('?page=3');
    const entries = window.history.length;

    await choose(filter, option);

    await waitFor(() => expect(lastQuery()).toEqual({ ...query, sort: 'for_you' }));
    expect(urlQuery()).toEqual(query);
    expect(window.history.length).toBe(entries + 1);
  });

  it('waits 300 ms after typing, limits the search to 100 and resets the page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await open('?page=2');
    const before = roomCalls().length;

    await user.type(searchBox(), 'gr');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(roomCalls()).toHaveLength(before);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await waitFor(() => expect(lastQuery()).toEqual({ q: 'gr', sort: 'for_you' }));
    expect(roomCalls()).toHaveLength(before + 1);
    expect(urlQuery()).toEqual({ q: 'gr' });
    expect(searchBox()).toHaveAttribute('maxlength', '100');
  });

  it('shows only the pager buttons that lead somewhere', async () => {
    rooms([fixturePublicRoom], false);
    await open();
    expect(screen.queryByRole('button', { name: 'Previous' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Page \d+$/)).not.toBeInTheDocument();
  });

  it('goes to the next page and back, keeping the filters', async () => {
    rooms([fixturePublicRoom], true);
    await open('?level=beginner');
    expect(screen.queryByRole('button', { name: 'Previous' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(lastQuery()).toEqual({ level: 'beginner', page: '2', sort: 'for_you' }));
    expect(screen.getByText('Page 2')).toBeInTheDocument();

    rooms([fixturePublicRoom], false);
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(urlQuery()).toEqual({ level: 'beginner' }));
  });

  it('goes back to page 1 from an empty page further on', async () => {
    stub.setRoute('GET', '/api/rooms?*', {
      status: 200,
      body: { ...fixtureLobby, publicRooms: [], hasMore: false },
    });
    await open('?page=4');

    await waitFor(() => expect(window.location.search).toBe(''));
    expect(await screen.findByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();
  });

  it('clears every filter and moves focus to the list heading', async () => {
    await open('?q=graph&topic=algorithms&level=beginner&state=open');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));

    await waitFor(() => expect(window.location.search).toBe(''));
    expect(searchBox()).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
    expect(listHeading()).toHaveFocus();
  });

  it('keeps the old list, marked busy, while the next one loads', async () => {
    await open();
    stub.setRoute('GET', '/api/rooms?*', () => new Promise(() => {}));

    await choose('Level', 'Advanced');

    const title = screen.getByRole('heading', { name: 'DSA - Graph Sprint' });
    await waitFor(() => expect(title.closest('[aria-busy="true"]')).not.toBeNull());
  });

  it('shows of each room its title, topic, level, host, people, type and state', async () => {
    rooms([
      { ...fixturePublicRoom, participantCount: 3, state: 'focusing' },
      { ...fixturePublicRoom, id: 'room-b', slug: 'b', title: 'Break Room', state: 'break' },
      { ...fixturePublicRoom, id: 'room-o', slug: 'o', title: 'Idle Room', state: 'open' },
    ]);
    await open();

    expect(screen.getByText(/Hosted by Alex Rivera · 3 of 10 people online/)).toBeInTheDocument();
    expect(screen.getAllByText(/Algorithms · Intermediate · Focus/i)).toHaveLength(3);
    for (const state of ['Focusing', 'On a break', 'Open']) {
      expect(screen.getByText(state)).toBeInTheDocument();
    }
    expect(screen.queryByText('Live Session')).not.toBeInTheDocument();
  });

  it('refreshes every 5 seconds without moving the focus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    const view = screen.getByRole('button', { name: 'View room DSA - Graph Sprint' });
    view.focus();
    const before = roomCalls().length;

    rooms([{ ...fixturePublicRoom, participantCount: 8 }]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(await screen.findByText(/8 of 10 people online/)).toBeInTheDocument();
    expect(roomCalls()).toHaveLength(before + 1);
    expect(view).toHaveFocus();
  });

  it('opens the preview from "View room", never the lobby', async () => {
    await open();

    await user.click(screen.getByRole('button', { name: 'View room DSA - Graph Sprint' }));

    await waitFor(() => expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint'));
    expect(screen.queryByText('Create a new room')).not.toBeInTheDocument();
  });

  it('offers to clear filters when nothing matches', async () => {
    rooms([]);
    await open('?level=advanced');

    expect(screen.getByText('No rooms match these filters.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Clear filters' }).length).toBeGreaterThan(0);
  });

  it('offers to create a room when there is none', async () => {
    rooms([]);
    await open();

    expect(screen.getByText('No public rooms right now.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create a room' }));
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));
  });

  it('a trending topic sets the topic filter and moves to the list', async () => {
    await open();

    await user.click(screen.getByRole('button', { name: 'Find rooms for Algorithms' }));

    await waitFor(() => expect(urlQuery()).toEqual({ topic: 'algorithms' }));
    expect(listHeading()).toHaveFocus();
  });

  it('puts Rejoin first and enters at once', async () => {
    stub.setRoute('POST', `/api/rooms/${fixtureHistoryRoom.id}/join`, {
      status: 200,
      body: { ...fixtureJoinResponse, room: fixtureHistoryRoom },
    });
    await open();

    const rejoin = screen.getByRole('button', { name: 'Rejoin' });
    const card = rejoin.closest('section')!;
    expect(card.compareDocumentPosition(listHeading()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const text of [lastSession.title, lastSession.topic!, 'Open', '3 people online']) {
      expect(card).toHaveTextContent(text);
    }

    await user.click(rejoin);
    await answerJoin(fakeSocket, { roomId: fixtureHistoryRoom.id });

    await waitFor(() =>
      expect(window.location.pathname).toBe(`/rooms/${fixtureHistoryRoom.slug}`),
    );
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  });

  const lastSessionWith = (code: 'ROOM_FULL' | 'ROOM_CLOSED' | 'BANNED') =>
    stub.setRoute('GET', '/api/users/last-session', {
      status: 200,
      body: { ok: true, room: { ...lastSession, join: { allowed: false, code } } },
    });

  it('disables Rejoin and says why when the room is full', async () => {
    lastSessionWith('ROOM_FULL');
    await open();

    expect(screen.getByRole('button', { name: 'Rejoin' })).toBeDisabled();
    expect(screen.getByText('This room is full right now.')).toBeInTheDocument();
  });

  it.each(['ROOM_CLOSED', 'BANNED'] as const)('shows no Rejoin for %s', async (code) => {
    lastSessionWith(code);
    await open();

    expect(screen.queryByRole('button', { name: 'Rejoin' })).not.toBeInTheDocument();
    expect(screen.queryByText('Continue where you left off')).not.toBeInTheDocument();
  });

  it('shows no Rejoin while I am in a room', async () => {
    stub.setRoute('POST', `/api/rooms/${fixtureHistoryRoom.id}/join`, {
      status: 200,
      body: { ...fixtureJoinResponse, room: fixtureHistoryRoom },
    });
    await open();
    await user.click(screen.getByRole('button', { name: 'Rejoin' }));
    await answerJoin(fakeSocket, { roomId: fixtureHistoryRoom.id });
    await screen.findByText('Live Chat');

    await user.click(screen.getAllByRole('button', { name: /Explore/i })[0]);
    await screen.findByRole('heading', { name: 'Study rooms' });

    expect(screen.queryByRole('button', { name: 'Rejoin' })).not.toBeInTheDocument();
  });
});
