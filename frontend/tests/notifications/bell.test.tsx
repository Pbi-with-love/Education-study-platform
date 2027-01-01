import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import {
  emitNotificationNew,
  emitNotificationRead,
  makeNotification,
  waitForNotificationSocket,
} from '../helpers/notifications';

const ROOM = { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' };
const GROUP = { id: 'group-1', name: 'Graph Crew', icon: 'book' as const, color: 'teal' as const };
const ACTOR = { userId: 'user-2', username: 'sam', displayName: 'Sam Rivera', avatarUrl: null };

describe('NotificationBell and list panel (Spec 040)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    pool.reset();
    stub = installAppStub();
    stub.setRoute('GET', '/api/groups', {
      status: 200,
      body: { ok: true, groups: [], invitations: [] },
    });
    stub.setRoute('GET', '/api/groups/group-1', {
      status: 200,
      body: {
        ok: true,
        group: {
          id: 'group-1',
          name: 'Graph Crew',
          description: '',
          icon: 'book',
          color: 'primary',
          ownerId: 'user-1',
          myRole: 'member',
          memberCount: 2,
          activeRoom: null,
          createdAt: '2026-12-20T00:00:00.000Z',
        },
        members: [],
      },
    });
    stub.setRoute('GET', '/api/groups/group-1/last-session', {
      status: 200,
      body: { ok: true, lastSession: null },
    });
    stub.setRoute('GET', '/api/groups/group-1/week', {
      status: 200,
      body: { ok: true, week: { startsAt: '2026-12-21T00:00:00Z', endsAt: '2026-12-28T00:00:00Z', minutes: 0, goalMinutes: null, timeZone: 'UTC' } },
    });
    stub.setRoute('GET', '/api/groups/group-1/challenge', {
      status: 200, body: { ok: true, challenge: null, link: null },
    });
    stub.setRoute('GET', '/api/groups/group-1/streak', {
      status: 200,
      body: { ok: true, streak: { weeks: 0, thisWeek: false, timeZone: 'UTC' } },
    });
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
  });

  it('shows no count at 0, shows 3 unread, shows 99+ at 100, and has no live region on the bell', async () => {
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [], hasMore: false, unread: 0 },
    });
    const { unmount } = renderAt('/explore');
    const bellZero = await screen.findByRole('button', { name: 'Notifications' });
    expect(bellZero).not.toHaveAttribute('aria-live');
    expect(bellZero.textContent?.trim()).toBe('');
    unmount();

    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [], hasMore: false, unread: 3 },
    });
    const view3 = renderAt('/explore');
    const bellThree = await screen.findByRole('button', { name: 'Notifications, 3 unread' });
    expect(bellThree).toHaveTextContent('3');
    expect(bellThree.querySelector('[aria-live]')).toBeNull();
    view3.unmount();

    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [], hasMore: false, unread: 100 },
    });
    renderAt('/explore');
    const bellHundred = await screen.findByRole('button', { name: 'Notifications, 100 unread' });
    expect(bellHundred).toHaveTextContent('99+');
  });

  it('shows no count while loading (unknown) or when initial load fails, and supports retry in panel', async () => {
    const user = userEvent.setup();
    let resolveLoad!: (res: { status: number; body: unknown }) => void;
    stub.setRoute(
      'GET',
      '/api/notifications',
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );

    renderAt('/explore');
    const bell = await screen.findByRole('button', { name: 'Notifications' });
    await waitFor(() => expect(resolveLoad).toBeTypeOf('function'));
    expect(bell.textContent?.trim()).toBe('');

    // Reject with 500
    resolveLoad({ status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } });
    await user.click(bell);

    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(await within(dialog).findByText('Could not load this. Try again.')).toBeInTheDocument();
    expect(bell).toHaveAccessibleName('Notifications');

    // Retry succeeds
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [], hasMore: false, unread: 0 },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(
      await within(dialog).findByText(
        'Nothing yet. You see it here when someone mentions you, answers you or invites you.',
      ),
    ).toBeInTheDocument();
  });

  it('opening marks shown items as read, keeps "New" until panel closes, and handles Load more & Mark all as read', async () => {
    const user = userEvent.setup();
    const n1 = makeNotification({ id: 'n-1', type: 'mention', isRead: false, actor: ACTOR, room: ROOM });
    const n2 = makeNotification({
      id: 'n-2',
      type: 'question_answered',
      isRead: false,
      actor: ACTOR,
      room: ROOM,
    });
    const n3 = makeNotification({
      id: 'n-3',
      type: 'answer_accepted',
      isRead: false,
      actor: null,
      room: ROOM,
    });

    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [n1, n2], hasMore: true, unread: 4 },
    });
    stub.setRoute('GET', '/api/notifications?before=n-2', {
      status: 200,
      body: { ok: true, notifications: [n3], hasMore: false, unread: 2 },
    });
    stub.setRoute(
      'POST',
      '/api/notifications/read',
      { status: 200, body: { ok: true, unread: 2 } },
      { status: 200, body: { ok: true, unread: 1 } },
      { status: 200, body: { ok: true, unread: 0 } },
    );

    renderAt('/explore');
    const bell = await screen.findByRole('button', { name: 'Notifications, 4 unread' });
    await user.click(bell);

    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(await within(dialog).findByText('Sam Rivera mentioned you in DSA Graph Sprint.')).toBeInTheDocument();
    expect(within(dialog).getAllByText('New')).toHaveLength(2);

    // Marked shown IDs as read
    await waitFor(() => {
      const readCall = stub.calls.find((c) => c.method === 'POST' && c.path === '/api/notifications/read');
      expect(readCall?.jsonBody).toEqual({ ids: ['n-1', 'n-2'] });
    });

    // Unread beyond loaded -> "Mark all as read" is visible
    expect(within(dialog).getByRole('button', { name: 'Mark all as read' })).toBeInTheDocument();

    // Load more -> marks n-3 as read and keeps "New"
    await user.click(within(dialog).getByRole('button', { name: 'Load more' }));
    expect(await within(dialog).findByText('Your answer was accepted in DSA Graph Sprint.')).toBeInTheDocument();
    await waitFor(() => {
      const readCalls = stub.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/notifications/read',
      );
      expect(readCalls).toHaveLength(2);
      expect(readCalls[1].jsonBody).toEqual({ ids: ['n-3'] });
    });
    expect(within(dialog).getAllByText('New')).toHaveLength(3);

    // Still 1 unread beyond loaded -> click "Mark all as read"
    await user.click(within(dialog).getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => {
      const readCalls = stub.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/notifications/read',
      );
      expect(readCalls).toHaveLength(3);
      expect(readCalls[2].jsonBody).toEqual({ all: true });
    });
    await waitFor(() => {
      expect(within(dialog).queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument();
    });

    // Close with Escape -> focus returns to bell, and reopening no longer shows "New"
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bell).toHaveFocus();

    await user.click(bell);
    const dialog2 = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(within(dialog2).queryByText('New')).not.toBeInTheDocument();

    // Close with Close button -> focus returns to bell
    await user.click(within(dialog2).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bell).toHaveFocus();
  });

  it('handles live notification:new (closed, open, duplicate id), notification:read from another tab, and reconnect', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [], hasMore: false, unread: 0 },
    });
    stub.setRoute('POST', '/api/notifications/read', {
      status: 200,
      body: { ok: true, unread: 0 },
    });

    renderAt('/explore');
    const bell = await screen.findByRole('button', { name: 'Notifications' });
    const liveSocket = await waitForNotificationSocket(pool);
    await waitFor(() =>
      expect(stub.calls.some((c) => c.method === 'GET' && c.path === '/api/notifications')).toBe(true),
    );
    const initialGetCount = stub.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/notifications',
    ).length;

    // Live while closed -> updates count without a GET request
    const live1 = makeNotification({ id: 'live-1', type: 'mention', isRead: false, actor: ACTOR, room: ROOM });
    await emitNotificationNew(liveSocket, live1, 1);
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/notifications').length,
    ).toBe(initialGetCount);

    // Duplicate id changes nothing
    await emitNotificationNew(pool.live, live1, 2);
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();

    // Another tab reads all via notification:read -> count clears
    await emitNotificationRead(pool.live, 0);
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();

    // Open panel, live notification arrives while open -> goes on top, shows "New", and is marked read
    await user.click(bell);
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    const live2 = makeNotification({
      id: 'live-2',
      type: 'group_invited',
      isRead: false,
      actor: ACTOR,
      room: null,
      group: GROUP,
    });
    await emitNotificationNew(pool.live, live2, 1);
    expect(await within(dialog).findByText('Sam Rivera invited you to Graph Crew.')).toBeInTheDocument();
    expect(within(dialog).getByText('New')).toBeInTheDocument();
    await waitFor(() => {
      const readCall = stub.calls.find(
        (c) =>
          c.method === 'POST' &&
          c.path === '/api/notifications/read' &&
          JSON.stringify(c.jsonBody) === JSON.stringify({ ids: ['live-2'] }),
      );
      expect(readCall).toBeDefined();
    });

    // Reconnect reloads notifications from server
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [live2, live1], hasMore: false, unread: 0 },
    });
    pool.live.connected = false;
    pool.live.trigger('disconnect', 'transport close');
    pool.live.connect();
    await waitFor(() => {
      expect(
        stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/notifications').length,
      ).toBeGreaterThan(initialGetCount);
    });
  });

  it('links each notification type to its destination and renders no link when place is gone', async () => {
    const user = userEvent.setup();
    const nRoom = makeNotification({ id: 'link-room', type: 'mention', isRead: true, actor: ACTOR, room: ROOM });
    const nGroup = makeNotification({
      id: 'link-group',
      type: 'mention',
      isRead: true,
      actor: ACTOR,
      room: null,
      group: GROUP,
    });
    const nInvite = makeNotification({
      id: 'link-invite',
      type: 'group_invited',
      isRead: true,
      actor: ACTOR,
      room: null,
      group: GROUP,
    });
    const nGone = makeNotification({
      id: 'link-gone',
      type: 'mention',
      isRead: true,
      actor: ACTOR,
      room: null,
      group: null,
    });

    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [nRoom, nGroup, nInvite, nGone], hasMore: false, unread: 0 },
    });

    renderAt('/explore');
    const bell = await screen.findByRole('button', { name: 'Notifications' });
    await user.click(bell);

    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(
      await within(dialog).findByRole('link', { name: /Sam Rivera mentioned you in DSA Graph Sprint\./ }),
    ).toHaveAttribute('href', '/rooms/dsa-graph-sprint');
    expect(
      within(dialog).getByRole('link', { name: /Sam Rivera mentioned you in Graph Crew\./ }),
    ).toHaveAttribute('href', '/groups/group-1');
    expect(
      within(dialog).getByRole('link', { name: /Sam Rivera invited you to Graph Crew\./ }),
    ).toHaveAttribute('href', '/groups');

    const goneText = within(dialog).getByText(
      'Sam Rivera mentioned you in a place you can no longer open.',
    );
    expect(goneText.closest('a')).toBeNull();
    expect(goneText.closest('button')).toBeNull();

    // Clicking room link closes panel and navigates to room preview without auto-joining
    await user.click(
      within(dialog).getByRole('link', { name: /Sam Rivera mentioned you in DSA Graph Sprint\./ }),
    );
    await waitFor(() => expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(stub.calls.some((c) => c.path === '/api/rooms/room-1/join')).toBe(false);
  });
});
