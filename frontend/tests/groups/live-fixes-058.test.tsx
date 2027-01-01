import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { GroupChat } from '../../src/features/groups/GroupChat';
import { mockMedia } from '../helpers/media';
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
  vi.useRealTimers();
  media.restore();
  app?.api.restore();
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

describe('Spec 058 AC1: Group reports Delete action', () => {
  it('offers Delete only for messages that can still be deleted, and updates without reopening', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ group: makeGroup('moderator') });
    installGroupChatRoutes(app, {
      messages: [
        makeGroupMessage({
          id: 'm-live',
          body: 'Still here spam',
          senderUserId: sam.userId,
          senderName: sam.displayName,
        }),
      ],
      reports: [
        makeGroupReport({
          id: 'r-gone',
          targetType: 'message',
          targetId: 'm-already-deleted',
          content: 'Already gone spam',
          reportedUser: sam,
        }),
        makeGroupReport({
          id: 'r-live',
          targetType: 'message',
          targetId: 'm-live',
          content: 'Still here spam',
          reportedUser: sam,
        }),
      ],
    });

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Still here spam')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reports' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reports' });
    const items = await within(dialog).findAllByRole('listitem');
    expect(items).toHaveLength(2);

    // Report for already-deleted message: no Delete button, keeps Remove from group
    expect(within(items[0]).getByText('Already gone spam')).toBeInTheDocument();
    expect(within(items[0]).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(within(items[0]).getByRole('button', { name: 'Remove from group' })).toBeInTheDocument();

    // Report for live message: offers both Delete and Remove from group
    expect(within(items[1]).getByText('Still here spam')).toBeInTheDocument();
    expect(within(items[1]).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(within(items[1]).getByRole('button', { name: 'Remove from group' })).toBeInTheDocument();

    // Delete from Reports dialog -> updates immediately without reopening, keeps Remove from group
    await user.click(within(items[1]).getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this message for everyone?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      const updatedItems = within(screen.getByRole('dialog', { name: 'Reports' })).getAllByRole('listitem');
      expect(within(updatedItems[1]).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
      expect(within(updatedItems[1]).getByRole('button', { name: 'Remove from group' })).toBeInTheDocument();
    });
  });

  it('removes Delete from an open Reports dialog when group:message:deleted arrives live', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ group: makeGroup('owner') });
    installGroupChatRoutes(app, {
      messages: [
        makeGroupMessage({
          id: 'm-live-2',
          body: 'Live reported message',
          senderUserId: sam.userId,
          senderName: sam.displayName,
        }),
      ],
      reports: [
        makeGroupReport({
          id: 'r-live-2',
          targetType: 'message',
          targetId: 'm-live-2',
          content: 'Live reported message',
          reportedUser: sam,
        }),
      ],
    });

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Live reported message')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reports' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reports' });
    expect(await within(dialog).findByRole('button', { name: 'Delete' })).toBeInTheDocument();

    act(() => {
      pool.live.trigger('group:message:deleted', {
        groupId: GROUP_ID,
        messageId: 'm-live-2',
      });
    });

    await waitFor(() => {
      expect(within(dialog).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Remove from group' })).toBeInTheDocument();
    });
  });
});

describe('Spec 058 AC7 (039 missing cases)', () => {
  it('preserves scroll position after loading older messages', () => {
    const m2 = makeGroupMessage({ id: 'm-2', body: 'Message 2', createdAt: '2026-12-24T10:01:00.000Z' });
    const m3 = makeGroupMessage({ id: 'm-3', body: 'Message 3', createdAt: '2026-12-24T10:02:00.000Z' });
    const m1 = makeGroupMessage({ id: 'm-1', body: 'Older 1', createdAt: '2026-12-24T09:59:00.000Z' });

    const scrollRef = { current: null as HTMLDivElement | null };
    const baseProps = {
      myUserId: me.userId,
      role: 'owner' as const,
      members: [
        { ...me, role: 'owner' as const },
        { ...maya, role: 'member' as const },
      ],
      outbox: [],
      isLoading: false,
      isError: false,
      errorText: '',
      hasOlder: true,
      reachedStart: false,
      lastOlderAddedCount: null,
      lastSession: null,
      lastSessionStatus: 'loaded' as const,
      onRetry: () => {},
      onRetryLastSession: () => {},
      onLoadOlder: () => {},
      onSend: () => true,
      onRetryOutbox: () => {},
      onDeleteOutbox: () => {},
      onMessageAction: () => {},
      scrollContainerRef: scrollRef,
    };

    const { rerender } = render(
      <GroupChat {...baseProps} messages={[m2, m3]} olderStatus="idle" />,
    );

    const list = scrollRef.current!;
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 300 });
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 });
    list.scrollTop = 200;
    list.getBoundingClientRect = () =>
      ({ top: 100, bottom: 400, left: 0, right: 400, width: 400, height: 300, x: 0, y: 100, toJSON: () => {} });

    const m2El = list.querySelector<HTMLElement>('[data-message-id="m-2"]')!;
    m2El.getBoundingClientRect = () =>
      ({ top: 120, bottom: 170, left: 0, right: 400, width: 400, height: 50, x: 0, y: 120, toJSON: () => {} });

    // User scrolled up -> captures anchor m-2 at offset 20
    act(() => {
      list.dispatchEvent(new Event('scroll'));
    });

    rerender(<GroupChat {...baseProps} messages={[m2, m3]} olderStatus="loading" />);

    // Prepending m1 pushes m-2 down by 140px (top 120 -> 260)
    m2El.getBoundingClientRect = () =>
      ({ top: 260, bottom: 310, left: 0, right: 400, width: 400, height: 50, x: 0, y: 260, toJSON: () => {} });

    rerender(
      <GroupChat
        {...baseProps}
        messages={[m1, m2, m3]}
        olderStatus="idle"
        hasOlder={false}
        reachedStart={true}
        lastOlderAddedCount={1}
      />,
    );

    expect(list.scrollTop).toBe(340);
  });

  it('clears the group outbox on removal from the group', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ group: makeGroup('member') });
    installGroupChatRoutes(app, { messages: [] });

    const hanging = held(ok({ message: makeGroupMessage({ id: 'never-sent' }) }, 201));
    app.api.setRoute('POST', `${at}/messages`, () => hanging.promise);

    await renderPath(`/groups/${GROUP_ID}`);
    const input = await screen.findByRole('combobox', { name: 'Group chat message' });
    await user.type(input, 'Pending before kick{Enter}');
    expect(screen.getByText('Pending before kick')).toBeInTheDocument();
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    // User is removed from the group -> GET /api/groups/:id returns 404
    app.api.setRoute('GET', at, refuse(404, 'GROUP_NOT_FOUND'));
    app.api.setRoute('GET', `${at}/preview`, refuse(404, 'GROUP_NOT_FOUND'));
    act(() => {
      pool.live.trigger('group:changed', { groupId: GROUP_ID });
    });

    await waitFor(() => {
      expect(screen.queryByText('Pending before kick')).not.toBeInTheDocument();
    });

    // If re-added later and returning to the group, the old outbox item must NOT still be there
    app.api.setRoute('GET', at, () => ok({ group: app!.server.group }));
    await user.click(await screen.findByRole('link', { name: /DSA Club/ }));
    await screen.findByRole('combobox', { name: 'Group chat message' });
    expect(screen.queryByText('Pending before kick')).not.toBeInTheDocument();
    expect(screen.queryByText('Sending...')).not.toBeInTheDocument();
  });

  it('clears the group outbox on logout', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [] });
    app.api.setRoute('POST', '/api/auth/logout', () => ok({ message: 'Logged out' }));

    const hanging = held(ok({ message: makeGroupMessage({ id: 'never-sent' }) }, 201));
    app.api.setRoute('POST', `${at}/messages`, () => hanging.promise);

    await renderPath(`/groups/${GROUP_ID}`);
    const input = await screen.findByRole('combobox', { name: 'Group chat message' });
    await user.type(input, 'Pending before logout{Enter}');
    expect(screen.getByText('Pending before logout')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(screen.queryByText('Pending before logout')).not.toBeInTheDocument());
  });

  it('clears a failed "Not sent" outbox item when a late group:message arrives with the same clientMessageId', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [] });

    let capturedClientId = '';
    const hanging = held(ok({ message: makeGroupMessage({ id: 'never' }) }, 201));
    app.api.setRoute('POST', `${at}/messages`, ({ jsonBody }) => {
      capturedClientId = (jsonBody as { clientMessageId: string }).clientMessageId;
      return hanging.promise;
    });

    await renderPath(`/groups/${GROUP_ID}`);
    const input = await screen.findByRole('combobox', { name: 'Group chat message' });
    await user.type(input, 'Late arrival test{Enter}');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText('Not sent')).toBeInTheDocument();
    expect(capturedClientId).not.toBe('');

    act(() => {
      pool.live.trigger('group:message', {
        groupId: GROUP_ID,
        clientMessageId: capturedClientId,
        message: makeGroupMessage({
          id: 'm-late-arrived',
          body: 'Late arrival test',
          senderUserId: me.userId,
          senderName: me.displayName,
        }),
      });
    });

    await waitFor(() => expect(screen.queryByText('Not sent')).not.toBeInTheDocument());
    expect(screen.getAllByText('Late arrival test')).toHaveLength(1);
  });

  it('keeps the Load older messages button working after emptying the only loaded page', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [] });

    const page1Msg = makeGroupMessage({
      id: 'm-page1',
      body: 'Only message on page 1',
      senderUserId: me.userId,
      senderName: me.displayName,
      createdAt: '2026-12-24T10:00:00.000Z',
    });
    const page2Msg = makeGroupMessage({
      id: 'm-page2',
      body: 'Older page 2 message',
      senderUserId: maya.userId,
      senderName: maya.displayName,
      createdAt: '2026-12-23T10:00:00.000Z',
    });

    const loadMessages = ({ url }: { url: string }) => {
      const before = new URL(url, 'http://localhost:4000').searchParams.get('before');
      if (!before) return ok({ messages: [page1Msg], hasMore: true });
      return ok({ messages: [page2Msg], hasMore: false });
    };
    app.api.setRoute('GET', `${at}/messages`, loadMessages);
    app.api.setRoute('GET', `${at}/messages?*`, loadMessages);
    app.api.setRoute('DELETE', `${at}/messages/m-page1`, () => ok());

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Only message on page 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load older messages' })).toBeInTheDocument();

    // Delete the only message on page 1
    await user.click(screen.getByRole('button', { name: 'Actions for message from Alex Rivera' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(app!, 'DELETE', `${at}/messages/m-page1`)).toHaveLength(1));

    // Paging button stays visible and loads page 2
    const loadOlderBtn = screen.getByRole('button', { name: 'Load older messages' });
    expect(loadOlderBtn).toBeInTheDocument();
    await user.click(loadOlderBtn);
    expect(await screen.findByText('Older page 2 message')).toBeInTheDocument();
  });
});
