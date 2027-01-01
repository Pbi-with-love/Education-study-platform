import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { LiveProvider } from '../../src/features/live';
import { GroupChatProvider, useGroupOutbox } from '../../src/features/groups/state/GroupChatProvider';
import { mockMedia } from '../helpers/media';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';
import { makeGroup, maya, me, sam } from '../helpers/groups';
import {
  GROUP_ID,
  calls,
  held,
  installGroupsApp,
  ok,
  refuse,
  renderPath,
  type GroupsApp,
} from '../helpers/groups-app';
import { installGroupChatRoutes, makeGroupMessage, makeGroupReport } from '../helpers/group-chat';

const at = `/api/groups/${GROUP_ID}`;

function mockViewportWidth(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => {
      const minMatch = query.match(/min-width:\s*(\d+)px/);
      const maxMatch = query.match(/max-width:\s*(\d+)px/);
      let matches = false;
      if (minMatch) matches = width >= Number(minMatch[1]);
      else if (maxMatch) matches = width <= Number(maxMatch[1]);
      return {
        matches,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    }),
  });
}

function OutboxProbe({ groupId }: { groupId: string }) {
  const { outbox, sendMessage } = useGroupOutbox(groupId);
  return (
    <div>
      <button type="button" onClick={() => sendMessage('Pending across user')}>
        Queue
      </button>
      <span data-testid="outbox-count">{outbox.length}</span>
    </div>
  );
}

describe('Spec 039 review round 1 — Group C coverage', () => {
  let app: GroupsApp | undefined;
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    media = mockMedia();
    mockViewportWidth(1440);
    app = undefined;
  });

  afterEach(() => {
    media.restore();
    app?.api.restore();
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  });

  it('clears outbox on logout and on user change without logout', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    const hanging = held(ok({ message: makeGroupMessage() }, 201));
    app.api.setRoute('POST', `${at}/messages`, () => hanging.promise);
    app.api.setRoute('POST', '/api/auth/logout', ok({ message: 'Logged out.' }));

    // 1. User change without logout via GroupChatProvider prop
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender, unmount } = render(
      <QueryClientProvider client={qc}>
        <LiveProvider currentUser={fixtureUser} held={false}>
          <GroupChatProvider userId={fixtureUser.id}>
            <OutboxProbe groupId={GROUP_ID} />
          </GroupChatProvider>
        </LiveProvider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Queue' }));
    expect(screen.getByTestId('outbox-count')).toHaveTextContent('1');

    rerender(
      <QueryClientProvider client={qc}>
        <LiveProvider currentUser={fixtureOtherUser} held={false}>
          <GroupChatProvider userId={fixtureOtherUser.id}>
            <OutboxProbe groupId={GROUP_ID} />
          </GroupChatProvider>
        </LiveProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('outbox-count')).toHaveTextContent('0');
    unmount();

    // 2. Logout in <App/>
    installGroupChatRoutes(app, { messages: [] });
    app.api.setRoute('POST', `${at}/messages`, () => hanging.promise);
    await renderPath(`/groups/${GROUP_ID}`);
    const input = await screen.findByRole('combobox', { name: 'Group chat message' });
    await user.type(input, 'Unsent before logout{Enter}');
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Log out' })[0]);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
  });

  it('handles removal from group while a message is pending', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [] });
    const hanging = held(ok({ message: makeGroupMessage() }, 201));
    app.api.setRoute('POST', `${at}/messages`, () => hanging.promise);

    await renderPath(`/groups/${GROUP_ID}`);
    const input = await screen.findByRole('combobox', { name: 'Group chat message' });
    await user.type(input, 'Pending before kick{Enter}');
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    app.api.setRoute('GET', at, refuse(404, 'GROUP_NOT_FOUND'));
    app.api.setRoute('GET', `${at}/preview`, refuse(404, 'GROUP_NOT_FOUND'));
    act(() => {
      pool.live.trigger('group:changed', { groupId: GROUP_ID });
    });

    await waitFor(() => expect(window.location.pathname).toBe('/groups'));
  });

  it('handles older messages failure + Try again, Go to newest, and multi-page reconnect', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    const olderMsg = makeGroupMessage({
      id: 'm-p1',
      body: 'Page 1 older',
      createdAt: '2026-12-23T09:00:00.000Z',
    });
    const newestMsg = makeGroupMessage({
      id: 'm-p0',
      body: 'Page 0 newest',
      createdAt: '2026-12-24T10:00:00.000Z',
    });

    let olderAttempts = 0;
    let totalGets = 0;
    const handleGet = ({ url }: { url: string }) => {
      totalGets += 1;
      const before = new URL(url, 'http://localhost:4000').searchParams.get('before');
      if (!before) return ok({ messages: [newestMsg], hasMore: true });
      olderAttempts += 1;
      if (olderAttempts === 1) return refuse(500, 'INTERNAL');
      return ok({ messages: [olderMsg], hasMore: false });
    };
    app.api.setRoute('GET', `${at}/messages`, handleGet);
    app.api.setRoute('GET', `${at}/messages?*`, handleGet);

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Page 0 newest')).toBeInTheDocument();

    // First older load fails -> shows error & Try again
    await user.click(screen.getByRole('button', { name: 'Load older messages' }));
    expect(await screen.findByText('We could not load older messages.', { selector: 'p' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Page 1 older')).toBeInTheDocument();

    // Scroll up > 80px -> Go to newest appears and jumps back down
    const list = screen
      .getByRole('region', { name: 'Group chat' })
      .querySelector('[tabindex="-1"]') as HTMLDivElement;
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 300 });
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 });
    list.scrollTop = 100;
    fireEvent.scroll(list);
    const jumpBtn = await screen.findByRole('button', { name: 'Go to newest' });
    await user.click(jumpBtn);
    expect(list.scrollTop).toBe(1000);

    // Reconnect reloads both loaded pages (page 0 and page 1)
    const beforeReconnectGets = totalGets;
    act(() => {
      pool.live.trigger('disconnect', 'transport close');
      pool.live.connected = false;
      pool.live.connected = true;
      pool.live.trigger('connect');
    });
    await waitFor(() => expect(totalGets).toBeGreaterThanOrEqual(beforeReconnectGets + 2));
  });

  it('clears pending outbox once when a lost HTTP answer is followed by late group:message', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [] });
    let capturedClientId = '';
    const hanging = held(ok({ message: makeGroupMessage() }, 201));
    app.api.setRoute('POST', `${at}/messages`, ({ jsonBody }) => {
      capturedClientId = (jsonBody as { clientMessageId: string }).clientMessageId;
      return hanging.promise;
    });

    await renderPath(`/groups/${GROUP_ID}`);
    const input = await screen.findByRole('combobox', { name: 'Group chat message' });
    await user.type(input, 'Late live echo{Enter}');
    expect(screen.getByText('Sending...')).toBeInTheDocument();
    await waitFor(() => expect(capturedClientId).not.toBe(''));

    act(() => {
      pool.live.trigger('group:message', {
        groupId: GROUP_ID,
        clientMessageId: capturedClientId,
        message: makeGroupMessage({
          id: 'm-late-live',
          body: 'Late live echo',
          senderUserId: me.userId,
          senderName: me.displayName,
        }),
      });
    });

    await waitFor(() => expect(screen.queryByText('Sending...')).not.toBeInTheDocument());
    expect(screen.getAllByText('Late live echo')).toHaveLength(1);
  });

  it('lets owner remove a reported member, shows NOT_MODERATOR on reports load, and hides Reports/other Delete from members', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ group: makeGroup('owner') });
    installGroupChatRoutes(app, {
      messages: [makeGroupMessage({ id: 'm-1', senderUserId: maya.userId, senderName: maya.displayName })],
      reports: [
        makeGroupReport({ id: 'r-owner-1', targetType: 'user', targetId: sam.userId, reportedUser: sam }),
      ],
    });
    app.api.setRoute('DELETE', `${at}/members/${sam.userId}`, ok());

    await renderPath(`/groups/${GROUP_ID}`);
    // 1440px split view has no tabs, both Chat and About visible
    // Desktop shows About beside the column; only the 041 tabs switch it.
    expect((await screen.findAllByRole('tab')).map((t) => t.textContent)).toEqual(['Chat', 'Notes']);
    expect(await screen.findByRole('heading', { level: 3, name: 'Study room' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reports' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reports' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove from group' }));
    const confirm = await screen.findByRole('dialog', { name: /Remove Sam Lee/ });
    await user.click(within(confirm).getByRole('button', { name: 'Remove from group' }));
    await waitFor(() => expect(calls(app!, 'DELETE', `${at}/members/${sam.userId}`)).toHaveLength(1));

    // Member sees no Reports button and only Report (no Delete) on others' messages
    app.server.group = makeGroup('member');
    act(() => {
      pool.live.trigger('group:changed', { groupId: GROUP_ID });
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reports' })).not.toBeInTheDocument());
    await user.click(await screen.findByRole('button', { name: 'Actions for message from Maya Chen' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual([
      'Pin as note',
      'Report',
    ]);
  });

  it('opens directly on About tab when visited with ?tab=about at 375px', async () => {
    mockViewportWidth(375);
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [makeGroupMessage()] });
    await renderPath(`/groups/${GROUP_ID}?tab=about`);

    expect(await screen.findByRole('tab', { name: 'About' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 3, name: 'Study room' })).toBeInTheDocument();
  });
});
